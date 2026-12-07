import { afterEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import { randomUUID } from "node:crypto";
import { enrichFarmlands, needsFarmland } from "../enrich";
import { LocalJsonStore } from "../store/local";
import type { AdapterBundle } from "../adapters";
import type { Candidate, FarmlandParcel } from "../types";

const tmpFiles: string[] = [];

function tempPath(): string {
  const file = path.join(os.tmpdir(), `nongji-enrich-${randomUUID()}.json`);
  tmpFiles.push(file);
  return file;
}

afterEach(async () => {
  for (const file of tmpFiles.splice(0)) await fs.rm(file, { force: true });
});

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  const farmlands: FarmlandParcel[] = [];
  return {
    id: "4375025330103790000",
    pnu: "4375025330103790000",
    sigunguCode: "43750",
    sigunguName: "진천군",
    legalDongCode: "4375025330",
    legalDongName: "덕산읍",
    jibun: "379",
    address: "충북 진천군 덕산읍 용몽리 379",
    buildingName: "천씨씨커피 진천덕산점",
    mainUseName: "제1종근린생활시설",
    detailUseName: "일반음식점",
    permitType: "허가",
    permitDate: "2025-10-10",
    platAreaM2: 298.8,
    totalFloorAreaM2: 198.3,
    buildingAreaM2: 150,
    floorCount: 2,
    platAreaPyeong: 90.4,
    poi: {
      status: "verified",
      matchedCount: 1,
      respondedCount: 1,
      primaryName: "천씨씨커피 진천덕산점",
      primaryCategory: "카페",
      providers: [],
      checkedAt: "2026-11-30T00:00:00.000Z",
    },
    farmlands,
    farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
    score: { score: 48, grade: "medium", factors: [] },
    sourceStatus: "verified",
    landStatus: "pending",
    firstSeenAt: "2026-11-30T00:00:00.000Z",
    lastSeenAt: "2026-11-30T00:00:00.000Z",
    seenCount: 3,
    lastRunId: "run-1",
    ...overrides,
  };
}

function parcel(overrides: Partial<FarmlandParcel> = {}): FarmlandParcel {
  return {
    pnu: "4375025330101060002",
    legalDongCode: "4375025330",
    legalDongName: "덕산읍",
    jibun: "106-2",
    jimok: "전",
    areaM2: 2117.4,
    distanceM: 0,
    lat: 36.910435,
    lng: 127.516799,
    sourceStatus: "verified",
    ...overrides,
  };
}

/** 팜맵 어댑터를 흉내낸다 (외부 호출 없음) */
function farmmapBundle(parcels: FarmlandParcel[]): AdapterBundle {
  return {
    buildings: {
      name: "건축HUB",
      live: true,
      fetchPermits: async () => ({ records: [], status: "verified", message: "", calls: 0 }),
      fetchRegisterDetail: async () => ({
        platAreaM2: null,
        totalFloorAreaM2: null,
        buildingAreaM2: null,
        mainUseName: null,
        detailUseName: null,
        status: "verified",
        message: null,
      }),
    },
    parcels: {
      name: "팜맵 판독(농경지 전자지도)",
      live: true,
      kind: "farmmap",
      geocode: async () => ({ lat: 36.9103966, lng: 127.5165125 }),
      findNearby: async () => ({ parcels, status: "verified", message: "팜맵 판독 반경 30m 내 2필지" }),
    },
    poi: {
      name: "카카오맵",
      live: true,
      verify: async () => {
        throw new Error("not used");
      },
    },
    usingMock: false,
    status: {
      buildings: { name: "건축HUB", live: true, reason: "" },
      parcels: { name: "팜맵 판독(농경지 전자지도)", live: true, reason: "", kind: "farmmap", geocode: true },
      poi: { name: "카카오맵", live: true, reason: "", providers: ["카카오맵"] },
    },
  };
}

describe("인접 농지 채우기 (팜맵)", () => {
  it("수집 대기 후보를 채우고 점수를 다시 계산한다 (수집 횟수는 늘리지 않는다)", async () => {
    const store = new LocalJsonStore(tempPath());
    const before = candidate();
    const done = candidate({
      id: "4375025330103710000",
      pnu: "4375025330103710000",
      jibun: "371",
      landStatus: "verified",
      landSource: "farmmap",
    });
    await store.upsert([before, done]);

    const result = await enrichFarmlands(
      {},
      {
        store,
        adapters: farmmapBundle([parcel(), parcel({ pnu: "4375025330103710000", jibun: "371", jimok: "전", distanceM: 1.9 })]),
      },
    );

    expect(result.ok).toBe(true);
    expect(result.source).toBe("farmmap");
    expect(result.processed).toBe(1);
    expect(result.remaining).toBe(0);
    expect(result.withFarmland).toBe(1);
    expect(result.parcels).toBe(2);

    const after = await store.get("4375025330103790000");
    expect(after?.landStatus).toBe("verified");
    expect(after?.landSource).toBe("farmmap");
    expect(after?.farmlands).toHaveLength(2);
    expect(after?.farmlandStats.total).toBe(2);
    expect(after?.farmlandStats.nearestM).toBe(0);
    // 인접 농지 2필지(전) + 전 포함 → 점수가 올라간다
    expect(after?.score.score).toBeGreaterThan(48);
    // 인접 농지만 보강한 갱신 — 누적 수집 횟수는 그대로
    expect(after?.seenCount).toBe(3);
  });

  it("시군구로 대상을 좁힐 수 있다", async () => {
    const store = new LocalJsonStore(tempPath());
    await store.upsert([
      candidate(),
      candidate({ id: "x", pnu: null, sigunguCode: "43770", sigunguName: "음성군", address: "충북 음성군 대소면 오산리 1" }),
    ]);

    const result = await enrichFarmlands(
      { regionCodes: ["43770"] },
      { store, adapters: farmmapBundle([parcel()]) },
    );
    expect(result.processed).toBe(1);
    // remaining 은 이번 요청 범위(음성) 기준이다 — 진천 후보는 손대지 않는다.
    expect(result.remaining).toBe(0);
    const left = await store.get("4375025330103790000");
    expect(left?.landStatus).toBe("pending");
  });

  it("이미 채운 후보(verified + 같은 소스)는 대상이 아니다", () => {
    expect(needsFarmland(candidate({ landStatus: "verified", landSource: "farmmap" }), "farmmap")).toBe(false);
    expect(needsFarmland(candidate({ landStatus: "verified", landSource: "vworld" }), "farmmap")).toBe(true);
    expect(needsFarmland(candidate({ landStatus: "pending" }), "farmmap")).toBe(true);
    expect(needsFarmland(candidate({ landStatus: "pending" }), null)).toBe(false);
  });

  it("소스가 미연동이면 오류로 알린다", async () => {
    const store = new LocalJsonStore(tempPath());
    const bundle = farmmapBundle([parcel()]);
    await expect(
      enrichFarmlands(
        {},
        {
          store,
          adapters: {
            ...bundle,
            parcels: {
              name: "미연동",
              live: false,
              geocode: async () => null,
              findNearby: async () => ({ parcels: [], status: "unconfigured", message: "" }),
            },
            status: { ...bundle.status, parcels: { ...bundle.status.parcels, live: false, kind: null } },
          },
        },
      ),
    ).rejects.toThrow(/연동/);
  });

  it("좌표가 없는 후보에 카카오 주소 검색 좌표를 저장한다 (점수·인접 필지는 그대로)", async () => {
    const store = new LocalJsonStore(tempPath());
    const before = candidate({ landStatus: "verified", landSource: "farmmap" });
    await store.upsert([before]);
    const scoreBefore = (await store.get(before.id))?.score.score;

    let geocodeCalls = 0;
    let nearbyLat: number | null | undefined;
    const bundle = farmmapBundle([parcel()]);
    bundle.parcels.geocode = async () => {
      geocodeCalls += 1;
      return { lat: 36.9103966, lng: 127.5165125 };
    };
    const originalNearby = bundle.parcels.findNearby;
    bundle.parcels.findNearby = async (query) => {
      nearbyLat = query.lat;
      return originalNearby(query);
    };

    const result = await enrichFarmlands({}, { store, adapters: bundle });

    expect(result.coordsUpdated).toBe(1);
    expect(result.coordsMissing).toBe(0);
    expect(result.coordsRemaining).toBe(0);
    expect(geocodeCalls).toBe(1);

    const after = await store.get(before.id);
    expect(after?.lat).toBe(36.9103966);
    expect(after?.lng).toBe(127.5165125);
    expect(after?.coordSource).toBe("kakao");
    expect(after?.coordPrecision).toBe("address");
    // 좌표만 더한 갱신 — 점수·인접 필지·수집 횟수는 그대로
    expect(after?.score.score).toBe(scoreBefore);
    expect(after?.farmlands).toEqual([]);
    expect(after?.seenCount).toBe(3);
    // 인접 농지를 건너뛸 때는 findNearby 를 호출하지 않는다.
    expect(nearbyLat).toBeUndefined();
  });

  it("이미 좌표가 있으면 다시 지오코딩하지 않고 그 좌표로 반경을 조회한다", async () => {
    const store = new LocalJsonStore(tempPath());
    await store.upsert([candidate({ lat: 36.91, lng: 127.51, coordSource: "kakao", coordPrecision: "place" })]);

    let geocodeCalls = 0;
    let nearbyLat: number | null | undefined;
    const bundle = farmmapBundle([parcel()]);
    bundle.parcels.geocode = async () => {
      geocodeCalls += 1;
      return { lat: 36.9103966, lng: 127.5165125 };
    };
    const originalNearby = bundle.parcels.findNearby;
    bundle.parcels.findNearby = async (query) => {
      nearbyLat = query.lat;
      return originalNearby(query);
    };

    const result = await enrichFarmlands({}, { store, adapters: bundle });

    expect(result.coordsUpdated).toBe(0);
    expect(geocodeCalls).toBe(0);
    expect(nearbyLat).toBe(36.91);
    const after = await store.get("4375025330103790000");
    expect(after?.coordPrecision).toBe("place");
    expect(after?.lat).toBe(36.91);
  });
});
