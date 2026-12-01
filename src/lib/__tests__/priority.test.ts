import { describe, expect, it } from "vitest";
import type { Candidate, PoiSummary } from "../types";
import {
  VEHICLE_WEIGHT,
  classifyVehicleIntake,
  compareCandidatePriority,
  isPoiVerified,
  priorityGroupOf,
  priorityIndexOf,
  priorityReasonOf,
  sortCandidatesByPriority,
  vehicleProfileOf,
} from "../priority";
import { sortCandidates } from "../store/types";

function poi(overrides: Partial<PoiSummary> = {}): PoiSummary {
  return {
    status: "verified",
    matchedCount: 1,
    respondedCount: 1,
    primaryName: "테스트 상호",
    primaryCategory: "음식점 > 카페 > 커피전문점",
    providers: [],
    checkedAt: "2026-11-30T00:00:00.000Z",
    ...overrides,
  };
}

function candidate(id: string, overrides: Partial<Candidate> = {}): Candidate {
  return {
    id,
    pnu: id,
    sigunguCode: "43750",
    sigunguName: "진천군",
    legalDongCode: "4375025000",
    legalDongName: "성석리",
    jibun: "412-3",
    address: "충청북도 진천군 성석리 412-3",
    buildingName: "(상호 없음)",
    mainUseName: "제2종근린생활시설",
    detailUseName: null,
    permitType: "허가",
    permitDate: "2026-01-10",
    platAreaM2: 150,
    totalFloorAreaM2: 220,
    buildingAreaM2: 90,
    floorCount: 2,
    platAreaPyeong: 45.4,
    poi: poi(),
    farmlands: [],
    farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
    score: { score: 50, grade: "medium", factors: [] },
    sourceStatus: "verified",
    landStatus: "verified",
    firstSeenAt: "2026-11-30T00:00:00.000Z",
    lastSeenAt: "2026-11-30T00:00:00.000Z",
    seenCount: 1,
    lastRunId: "run-1",
    ...overrides,
  };
}

describe("차량 유입 업종 판정", () => {
  it("카페·음식점·베이커리는 최상위(높음)로 본다", () => {
    expect(classifyVehicleIntake({ category: "음식점 > 카페 > 커피전문점 > 천씨씨커피" }).tier).toBe("high");
    expect(classifyVehicleIntake({ category: "음식점 > 한식" }).tier).toBe("high");
    expect(classifyVehicleIntake({ name: "읍내 베이커리" }).tier).toBe("high");
    expect(classifyVehicleIntake({ detailUseName: "휴게음식점" }).tier).toBe("high");
  });

  it("마트·물류·세차·자재·캠핑도 높음이다", () => {
    expect(classifyVehicleIntake({ category: "가정,생활 > 대형마트" }).tier).toBe("high");
    expect(classifyVehicleIntake({ category: "교통,수송 > 운송", name: "강산물류" }).tier).toBe("high");
    expect(classifyVehicleIntake({ name: "행복 세차장" }).tier).toBe("high");
    expect(classifyVehicleIntake({ name: "성석 건재" }).tier).toBe("high");
    expect(classifyVehicleIntake({ name: "산들 캠핑장" }).tier).toBe("high");
  });

  it("학원·PC방·편의점·공공기관은 보통이다", () => {
    expect(classifyVehicleIntake({ category: "교육,학문 > 학원 > 입시학원" }).tier).toBe("medium");
    expect(classifyVehicleIntake({ category: "가정,생활 > 여가시설 > 게임방,PC방" }).tier).toBe("medium");
    expect(classifyVehicleIntake({ detailUseName: "소매점" }).tier).toBe("medium");
    expect(classifyVehicleIntake({ category: "사회,공공기관 > 행정기관 > 상수도사업본부" }).tier).toBe("medium");
  });

  it("사무소·창고·마을회관은 낮음이다", () => {
    expect(classifyVehicleIntake({ name: "임곡리사무소" }).tier).toBe("low");
    expect(classifyVehicleIntake({ detailUseName: "창고" }).tier).toBe("low");
    expect(classifyVehicleIntake({ name: "미잠부락개발위원회 마을회관" }).tier).toBe("low");
    expect(classifyVehicleIntake({ name: "용정 공인중개사" }).tier).toBe("low");
  });

  it("'창고형매장'은 창고보다 먼저(높음)로 잡는다", () => {
    expect(classifyVehicleIntake({ name: "성석 창고형매장" }).tier).toBe("high");
  });

  it("업종 문구가 없으면 미판정", () => {
    const profile = classifyVehicleIntake({ mainUseName: "제1종근린생활시설" });
    expect(profile.tier).toBe("unknown");
    expect(profile.weight).toBe(0);
    expect(classifyVehicleIntake({}).tier).toBe("unknown");
  });

  it("카카오 그룹 코드가 있으면 문구보다 코드를 먼저 쓴다", () => {
    const profile = classifyVehicleIntake({ category: "기타", categoryGroupCode: "CE7" });
    expect(profile.tier).toBe("high");
    expect(profile.sector).toBe("카페·베이커리");
    expect(classifyVehicleIntake({ name: "행복 세차장", categoryGroupCode: "FD6" }).tier).toBe("high");
  });

  it("가중치는 높음 20 · 보통 8 · 낮음/미판정 0", () => {
    expect(VEHICLE_WEIGHT.high).toBe(20);
    expect(VEHICLE_WEIGHT.medium).toBe(8);
    expect(VEHICLE_WEIGHT.low).toBe(0);
    expect(VEHICLE_WEIGHT.unknown).toBe(0);
  });

  it("후보 문서에서 차량 유입을 계산한다 (POI 업종 우선)", () => {
    const cafe = candidate("4375025000100010001", {
      poi: poi({ primaryCategory: "음식점 > 카페 > 테마카페 > 디저트카페", primaryName: "소문난카페" }),
    });
    expect(vehicleProfileOf(cafe).tier).toBe("high");
    expect(vehicleProfileOf(cafe).sector).toBe("카페·베이커리");

    const office = candidate("4375025000100020002", {
      buildingName: "성석 사무소",
      poi: poi({ status: "manual_needed", matchedCount: 0, primaryName: null, primaryCategory: null }),
    });
    expect(vehicleProfileOf(office).tier).toBe("low");
  });
});

describe("현장 확인 우선순위 정렬", () => {
  const verifiedCafe = candidate("4375025000100010001", {
    score: { score: 40, grade: "low", factors: [] },
    poi: poi({ primaryCategory: "음식점 > 카페 > 커피전문점" }),
  });
  const verifiedOffice = candidate("4375025000100020002", {
    score: { score: 65, grade: "medium", factors: [] },
    buildingName: "성석 사무소",
    poi: poi({ primaryCategory: "서비스,산업 > 사무", primaryName: "성석 사무소" }),
  });
  const manual = candidate("4375025000100030003", {
    score: { score: 60, grade: "medium", factors: [] },
    buildingName: "(상호 없음)",
    poi: poi({ status: "manual_needed", matchedCount: 0, primaryName: null, primaryCategory: null }),
  });

  it("지도 검증은 수동 확인보다 앞선다 (점수가 낮아도)", () => {
    expect(priorityGroupOf(verifiedCafe)).toBe(0);
    expect(priorityGroupOf(verifiedOffice)).toBe(1);
    expect(priorityGroupOf(manual)).toBe(2);
    expect(sortCandidatesByPriority([manual, verifiedOffice, verifiedCafe]).map((c) => c.id)).toEqual([
      verifiedCafe.id,
      verifiedOffice.id,
      manual.id,
    ]);
  });

  it("검증된 차량유입 높은 업종이 검증된 사무 업종보다 앞선다", () => {
    expect(compareCandidatePriority(verifiedCafe, verifiedOffice)).toBeLessThan(0);
    expect(compareCandidatePriority(verifiedOffice, manual)).toBeLessThan(0);
  });

  it("정렬 지수는 점수 + 차량유입 가중이고 수동 확인은 가중을 얹지 않는다", () => {
    expect(priorityIndexOf(verifiedCafe)).toBe(60);
    expect(priorityIndexOf(verifiedOffice)).toBe(65);
    expect(priorityIndexOf(manual)).toBe(60);
  });

  it("같은 단계에서는 정렬 지수 → 점수 → 인접 필지 순", () => {
    const lowScoreHighFarm = candidate("4375025000100040004", {
      score: { score: 38, grade: "low", factors: [] },
      farmlandStats: { total: 6, jeon: 3, dap: 3, gwa: 0, areaM2: 0, nearestM: 8 },
      poi: poi({ primaryCategory: "음식점 > 한식" }),
    });
    const highScoreLowFarm = candidate("4375025000100050005", {
      score: { score: 44, grade: "low", factors: [] },
      farmlandStats: { total: 1, jeon: 1, dap: 0, gwa: 0, areaM2: 0, nearestM: 9 },
      poi: poi({ primaryCategory: "음식점 > 카페 > 디저트카페" }),
    });
    expect(compareCandidatePriority(highScoreLowFarm, lowScoreHighFarm)).toBeLessThan(0);

    const sameIndexHighFarm = candidate("4375025000100060006", {
      score: { score: 44, grade: "low", factors: [] },
      farmlandStats: { total: 3, jeon: 2, dap: 1, gwa: 0, areaM2: 0, nearestM: 7 },
      poi: poi({ primaryCategory: "음식점 > 한식" }),
    });
    expect(compareCandidatePriority(sameIndexHighFarm, highScoreLowFarm)).toBeLessThan(0);
  });

  it("저장소 정렬(sortCandidates)도 같은 순서를 쓴다", () => {
    const sorted = sortCandidates([manual, verifiedOffice, verifiedCafe]);
    expect(sorted.map((c) => c.id)).toEqual([verifiedCafe.id, verifiedOffice.id, manual.id]);
  });

  it("정렬 결과는 입력 순서와 무관하게 같다 (결정적)", () => {
    const list = [manual, verifiedOffice, verifiedCafe];
    const a = sortCandidatesByPriority(list).map((c) => c.id);
    const b = sortCandidatesByPriority([...list].reverse()).map((c) => c.id);
    expect(a).toEqual(b);
  });

  it("mock/미검증 후보는 실영업 검증으로 보지 않는다", () => {
    const mock = candidate("4375025000100070007", { poi: poi({ status: "mock", matchedCount: 2 }) });
    expect(isPoiVerified(mock)).toBe(false);
    expect(priorityGroupOf(mock)).toBe(2);
  });

  it("정렬 이유 문구에 단계·업종·가중치가 담긴다", () => {
    expect(priorityReasonOf(verifiedCafe)).toContain("①");
    expect(priorityReasonOf(verifiedCafe)).toContain("카페·베이커리");
    expect(priorityReasonOf(verifiedCafe)).toContain("+20");
    expect(priorityReasonOf(manual)).toContain("③");
    expect(priorityReasonOf(manual)).toContain("상호 없음");
  });
});
