import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { LocalJsonStore } from "../store/local";
import { mergeCandidate } from "../store/types";
import { farmlandStatsOf } from "../farmland";
import { scoreCandidate } from "../scoring";
import type { Candidate, FarmlandParcel } from "../types";

const tmpFiles: string[] = [];

function tempPath(): string {
  const file = path.join(os.tmpdir(), `nongji-store-${randomUUID()}.json`);
  tmpFiles.push(file);
  return file;
}

function farmland(pnu: string, jimok: "전" | "답" | "과", distanceM: number): FarmlandParcel {
  return {
    pnu,
    legalDongCode: "4375025000",
    legalDongName: "성석리",
    jibun: pnu.slice(-4),
    jimok,
    areaM2: 1200,
    distanceM,
    lat: null,
    lng: null,
    sourceStatus: "verified",
  };
}

function candidate(id: string, overrides: Partial<Candidate> = {}): Candidate {
  return {
    id,
    pnu: id.length === 19 ? id : null,
    sigunguCode: "43750",
    sigunguName: "진천군",
    legalDongCode: "4375025000",
    legalDongName: "성석리",
    jibun: "412-3",
    address: "충청북도 진천군 성석리 412-3",
    buildingName: "테스트 카페",
    mainUseName: "제2종근린생활시설",
    detailUseName: "휴게음식점",
    permitType: "허가",
    permitDate: "2026-01-10",
    platAreaM2: 150,
    totalFloorAreaM2: 220,
    buildingAreaM2: 90,
    floorCount: 2,
    platAreaPyeong: 45.4,
    poi: {
      status: "verified",
      matchedCount: 2,
      respondedCount: 2,
      primaryName: "테스트 카페",
      primaryCategory: "카페",
      providers: [],
      checkedAt: "2026-11-29T00:00:00.000Z",
    },
    farmlands: [],
    farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
    score: { score: 60, grade: "medium", factors: [] },
    sourceStatus: "verified",
    landStatus: "verified",
    firstSeenAt: "2026-11-29T00:00:00.000Z",
    lastSeenAt: "2026-11-29T00:00:00.000Z",
    seenCount: 1,
    lastRunId: "run-1",
    ...overrides,
  };
}

afterEach(async () => {
  for (const file of tmpFiles.splice(0)) {
    await fs.rm(file, { force: true });
  }
});

describe("로컬 JSON 저장소 (UPSERT)", () => {
  it("같은 PNU는 중복 저장하지 않고 갱신한다", async () => {
    const store = new LocalJsonStore(tempPath());
    const pnu = "4375025000104120003";

    const first = await store.upsert([candidate(pnu)]);
    expect(first).toEqual({ inserted: 1, updated: 0, total: 1 });

    const second = await store.upsert([
      candidate(pnu, {
        buildingName: "이름 변경",
        score: { score: 88, grade: "high", factors: [] },
        lastRunId: "run-2",
        lastSeenAt: "2026-12-01T00:00:00.000Z",
      }),
    ]);
    expect(second).toEqual({ inserted: 0, updated: 1, total: 1 });

    const all = await store.list();
    expect(all).toHaveLength(1);
    expect(all[0].buildingName).toBe("이름 변경");
    expect(all[0].score.score).toBe(88);
    expect(all[0].lastRunId).toBe("run-2");
  });

  it("최초 수집 시각을 보존하고 누적 횟수를 증가시킨다", async () => {
    const store = new LocalJsonStore(tempPath());
    const pnu = "4375025000104120003";

    await store.upsert([candidate(pnu, { firstSeenAt: "2026-11-01T00:00:00.000Z", seenCount: 1 })]);
    await store.upsert([candidate(pnu, { firstSeenAt: "2026-11-30T00:00:00.000Z", seenCount: 1 })]);

    const saved = await store.get(pnu);
    expect(saved?.firstSeenAt).toBe("2026-11-01T00:00:00.000Z");
    expect(saved?.seenCount).toBe(2);
  });

  it("파일에 영속화되어 새 인스턴스에서도 읽힌다", async () => {
    const file = tempPath();
    const pnu = "4375025000104120003";
    await new LocalJsonStore(file).upsert([candidate(pnu)]);

    const reopened = new LocalJsonStore(file);
    const all = await reopened.list();
    expect(all).toHaveLength(1);
    expect(all[0].id).toBe(pnu);
  });

  it("점수 내림차순으로 정렬해 돌려준다", async () => {
    const store = new LocalJsonStore(tempPath());
    await store.upsert([
      candidate("4375025000100010001", { score: { score: 30, grade: "low", factors: [] } }),
      candidate("4375025000100020002", { score: { score: 92, grade: "high", factors: [] } }),
      candidate("4375025000100030003", { score: { score: 55, grade: "medium", factors: [] } }),
    ]);
    const all = await store.list();
    expect(all.map((c) => c.score.score)).toEqual([92, 55, 30]);
  });

  it("clear로 전체 삭제한다", async () => {
    const store = new LocalJsonStore(tempPath());
    await store.upsert([candidate("4375025000100010001"), candidate("4375025000100020002")]);
    expect(await store.clear()).toBe(2);
    expect(await store.list()).toHaveLength(0);
  });

  it("수집 대기(pending) 갱신은 이미 채운 팜맵 필지·점수를 지우지 않는다", async () => {
    const store = new LocalJsonStore(tempPath());
    const pnu = "4375025000104120003";
    const farmlands: FarmlandParcel[] = [
      farmland("4375025000101060002", "전", 0),
      farmland("4375025000101060003", "답", 1.9),
    ];
    const existingScore = scoreCandidate({
      poi: candidate(pnu).poi,
      platAreaM2: 150,
      totalFloorAreaM2: 220,
      buildingAreaM2: candidate(pnu).buildingAreaM2,
      farmlands,
      landStatus: "verified",
    });
    await store.upsert([
      candidate(pnu, {
        landStatus: "verified",
        landSource: "farmmap",
        farmlands,
        farmlandStats: farmlandStatsOf(farmlands),
        score: existingScore,
      }),
    ]);

    // 다음날 재수집: 함수 시간 예산을 넘겨 인접 농지를 조회하지 못한 경우(pending)
    const result = await store.upsert([
      candidate(pnu, {
        landStatus: "pending",
        landSource: "farmmap",
        farmlands: [],
        farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
        score: { score: 30, grade: "low", factors: [] },
        lastRunId: "run-2",
        lastSeenAt: "2026-12-01T00:00:00.000Z",
      }),
    ]);
    expect(result.updated).toBe(1);

    const saved = await store.get(pnu);
    expect(saved?.farmlands).toHaveLength(2);
    expect(saved?.landStatus).toBe("verified");
    expect(saved?.landSource).toBe("farmmap");
    expect(saved?.farmlandStats.total).toBe(2);
    expect(saved?.score.score).toBe(existingScore.score);
    expect(saved?.score.factors.find((factor) => factor.key === "farmlandCount")?.points).toBe(15);
    // 재수집된 문서 정보는 새 값으로 갱신된다.
    expect(saved?.lastRunId).toBe("run-2");
  });

  it("새로 조회된 verified 결과는 기존 필지보다 우선한다", () => {
    const oldParcels = [farmland("4375025000101060002", "전", 0)];
    const newParcels = [farmland("4375025000101060009", "답", 2.4)];
    const existing = candidate("4375025000104120003", {
      landStatus: "verified",
      landSource: "farmmap",
      farmlands: oldParcels,
      farmlandStats: farmlandStatsOf(oldParcels),
    });
    const incoming = candidate("4375025000104120003", {
      landStatus: "verified",
      landSource: "farmmap",
      farmlands: newParcels,
      farmlandStats: farmlandStatsOf(newParcels),
    });
    const merged = mergeCandidate(existing, incoming);
    expect(merged.farmlands.map((parcel) => parcel.pnu)).toEqual(["4375025000101060009"]);
    expect(merged.farmlandStats.total).toBe(1);
  });

  it("인접 농지 소스가 바뀌면 기존 필지를 억지로 붙이지 않는다", () => {
    const parcels = [farmland("4375025000101060002", "전", 0)];
    const existing = candidate("4375025000104120003", {
      landStatus: "verified",
      landSource: "vworld",
      farmlands: parcels,
      farmlandStats: farmlandStatsOf(parcels),
    });
    const incoming = candidate("4375025000104120003", {
      landStatus: "pending",
      landSource: "farmmap",
      farmlands: [],
      farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
    });
    const merged = mergeCandidate(existing, incoming);
    expect(merged.farmlands).toEqual([]);
    expect(merged.landStatus).toBe("pending");
  });

  it("조회 실패(api_error) 갱신도 이미 채운 필지를 지우지 않는다", () => {
    const parcels = [farmland("4375025000101060002", "전", 0)];
    const existing = candidate("4375025000104120003", {
      landStatus: "verified",
      landSource: "farmmap",
      farmlands: parcels,
      farmlandStats: farmlandStatsOf(parcels),
    });
    const incoming = candidate("4375025000104120003", {
      landStatus: "api_error",
      landSource: "farmmap",
      farmlands: [],
      farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
    });
    const merged = mergeCandidate(existing, incoming);
    expect(merged.farmlands).toHaveLength(1);
    expect(merged.landStatus).toBe("verified");
  });

  it("mergeCandidate는 기존 최초 시각을 유지한다", () => {
    const existing = candidate("4375025000100010001", {
      firstSeenAt: "2026-01-01T00:00:00.000Z",
      seenCount: 3,
    });
    const incoming = candidate("4375025000100010001", {
      firstSeenAt: "2026-12-01T00:00:00.000Z",
      seenCount: 1,
    });
    const merged = mergeCandidate(existing, incoming);
    expect(merged.firstSeenAt).toBe("2026-01-01T00:00:00.000Z");
    expect(merged.seenCount).toBe(4);
  });

  it("저장된 후보 좌표를 재수집 때 잃지 않는다", () => {
    const saved = candidate("4375025000104120003", {
      lat: 36.910435,
      lng: 127.516799,
      coordSource: "kakao",
      coordPrecision: "place",
    });
    const incomingWithoutCoords = candidate("4375025000104120003", { lat: null, lng: null });
    const merged = mergeCandidate(saved, incomingWithoutCoords);
    expect(merged.lat).toBe(36.910435);
    expect(merged.lng).toBe(127.516799);
    expect(merged.coordSource).toBe("kakao");
    expect(merged.coordPrecision).toBe("place");

    const incomingAddress = candidate("4375025000104120003", {
      lat: 36.82,
      lng: 127.44,
      coordSource: "kakao",
      coordPrecision: "address",
    });
    const downgraded = mergeCandidate(saved, incomingAddress);
    expect(downgraded.lat).toBe(36.910435);
    expect(downgraded.coordPrecision).toBe("place");

    const incomingNewPlace = candidate("4375025000104120003", {
      lat: 36.91,
      lng: 127.52,
      coordSource: "kakao",
      coordPrecision: "place",
    });
    const fresher = mergeCandidate(saved, incomingNewPlace);
    expect(fresher.lat).toBe(36.91);
    expect(fresher.lng).toBe(127.52);
  });
});
