import { describe, expect, it } from "vitest";
import { sanitizeCandidate } from "../store/sanitize";
import type { Candidate, FarmlandParcel } from "../types";

function parcel(overrides: Partial<FarmlandParcel> = {}): FarmlandParcel {
  return {
    pnu: "4377025321106760004",
    legalDongCode: "4377025321",
    legalDongName: "무극리",
    jibun: "676-4",
    jimok: "전",
    areaM2: 545.7,
    distanceM: 7.9,
    lat: null,
    lng: null,
    sourceStatus: "verified",
    ...overrides,
  };
}

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    id: "4377025321106750000",
    pnu: "4377025321106750000",
    sigunguCode: "43770",
    sigunguName: "음성군",
    legalDongCode: "4377025321",
    legalDongName: "무극리",
    jibun: "675",
    address: "충청북도 음성군 금왕읍 무극리 675",
    buildingName: "(상호 없음)",
    mainUseName: "제2종근린생활시설",
    detailUseName: "소매점",
    permitType: "허가",
    permitDate: "2026-05-01",
    platAreaM2: 212,
    totalFloorAreaM2: 386,
    buildingAreaM2: 120,
    floorCount: 2,
    platAreaPyeong: 64.1,
    poi: {
      status: "verified",
      matchedCount: 1,
      respondedCount: 1,
      primaryName: "무극 상가",
      primaryCategory: "소매",
      providers: [],
      checkedAt: "2026-11-29T00:00:00.000Z",
    },
    farmlands: [parcel(), parcel({ pnu: "4377025321106770000", jibun: "677", jimok: "답", sourceStatus: "mock" })],
    farmlandStats: { total: 2, jeon: 1, dap: 1, gwa: 0, areaM2: 1000, nearestM: 7.9 },
    score: {
      score: 84,
      grade: "high",
      factors: [
        { key: "farmlandCount", label: "인접 농지 필지 수", points: 15, maxPoints: 25, detail: "전·답·과 2필지" },
      ],
    },
    sourceStatus: "verified",
    firstSeenAt: "2026-11-20T00:00:00.000Z",
    lastSeenAt: "2026-11-29T00:00:00.000Z",
    seenCount: 2,
    lastRunId: "run-1",
    ...overrides,
  };
}

describe("저장된 목업 필지 정리 (읽기 시점)", () => {
  it("목업 필지를 떼어내고 미연동 상태로 표시하며 점수를 다시 계산한다", () => {
    const cleaned = sanitizeCandidate(candidate());

    expect(cleaned.farmlands).toHaveLength(1);
    expect(cleaned.farmlands.every((p) => p.sourceStatus !== "mock")).toBe(true);
    expect(cleaned.landStatus).toBe("verified");
    expect(cleaned.legacyMockParcels).toBe(1);
    expect(cleaned.farmlandStats.total).toBe(1);
  });

  it("landStatus 가 없는 옛 문서는 미연동으로 표시하고 가짜 필지를 모두 비운다", () => {
    const legacy = candidate({
      farmlands: [parcel({ sourceStatus: "mock" }), parcel({ pnu: "4377025321106780000", sourceStatus: "mock" })],
    });
    const cleaned = sanitizeCandidate(legacy);

    expect(cleaned.farmlands).toEqual([]);
    expect(cleaned.landStatus).toBe("unconfigured");
    expect(cleaned.legacyMockParcels).toBe(2);
    expect(cleaned.farmlandStats).toEqual({ total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null });

    const farmFactor = cleaned.score.factors.find((factor) => factor.key === "farmlandCount");
    expect(farmFactor?.points).toBe(0);
    expect(farmFactor?.detail).toContain("미조회");
    const riceFactor = cleaned.score.factors.find((factor) => factor.key === "riceField");
    expect(riceFactor?.points).toBe(0);
  });

  it("landStatus 가 있는 새 문서는 그대로 둔다", () => {
    const fresh = candidate({ landStatus: "unconfigured", farmlands: [] });
    expect(sanitizeCandidate(fresh)).toBe(fresh);
  });

  it("실데이터 필지만 있던 옛 문서는 필지를 유지하고 상태를 verified 로 채운다", () => {
    const legacy = candidate({ farmlands: [parcel()] });
    const cleaned = sanitizeCandidate(legacy);
    expect(cleaned.landStatus).toBe("verified");
    expect(cleaned.farmlands).toHaveLength(1);
    expect(cleaned.legacyMockParcels).toBeUndefined();
  });
});
