import { afterEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { LocalJsonStore } from "../store/local";
import { mergeCandidate } from "../store/types";
import type { Candidate } from "../types";

const tmpFiles: string[] = [];

function tempPath(): string {
  const file = path.join(os.tmpdir(), `nongji-store-${randomUUID()}.json`);
  tmpFiles.push(file);
  return file;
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
});
