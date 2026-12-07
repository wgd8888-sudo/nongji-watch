import { describe, expect, it } from "vitest";
import { describeCandidateFilter, fileNameTagOf, filterCandidates, parseFilter, type CandidateFilter } from "../server/query";
import { NO_BUILDING_NAME } from "../constants";
import type { Candidate } from "../types";

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    id: "4375025000104120003",
    pnu: "4375025000104120003",
    sigunguCode: "43750",
    sigunguName: "진천군",
    legalDongCode: "4375025000",
    legalDongName: "성석리",
    jibun: "412-3",
    address: "충청북도 진천군 성석리 412-3",
    buildingName: "성석 카페 온달",
    mainUseName: "제2종근린생활시설",
    detailUseName: "휴게음식점",
    permitType: "허가",
    permitDate: "2026-01-10",
    platAreaM2: 168.4,
    totalFloorAreaM2: 214.6,
    buildingAreaM2: 92.1,
    floorCount: 2,
    platAreaPyeong: 50.9,
    poi: {
      status: "verified",
      matchedCount: 1,
      respondedCount: 1,
      primaryName: "성석 카페 온달",
      primaryCategory: "카페",
      providers: [],
      checkedAt: "2026-11-29T00:00:00.000Z",
    },
    farmlands: [],
    farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
    score: { score: 70, grade: "high", factors: [] },
    sourceStatus: "verified",
    firstSeenAt: "2026-11-01T00:00:00.000Z",
    lastSeenAt: "2026-11-29T00:00:00.000Z",
    seenCount: 1,
    lastRunId: "run-1",
    ...overrides,
  };
}

const nameless = candidate({
  id: "4375025000104130001",
  pnu: "4375025000104130001",
  jibun: "413",
  address: "충청북도 진천군 성석리 413",
  buildingName: NO_BUILDING_NAME,
  poi: {
    status: "manual_needed",
    matchedCount: 0,
    respondedCount: 1,
    primaryName: null,
    primaryCategory: null,
    providers: [],
    checkedAt: "2026-11-29T00:00:00.000Z",
  },
});

const poiOnly = candidate({
  id: "4375025000104140002",
  pnu: "4375025000104140002",
  jibun: "379",
  legalDongName: "용몽리",
  address: "충청북도 진천군 덕산읍 용몽리 379",
  buildingName: NO_BUILDING_NAME,
  poi: {
    status: "verified",
    matchedCount: 1,
    respondedCount: 1,
    primaryName: "천씨씨커피 진천덕산점",
    primaryCategory: "카페",
    providers: [],
    checkedAt: "2026-11-29T00:00:00.000Z",
  },
});

describe("후보 필터 쿼리", () => {
  it("name 쿼리를 해석한다", () => {
    expect(parseFilter(new URLSearchParams("name=with")).name).toBe("with");
    expect(parseFilter(new URLSearchParams("name=without")).name).toBe("without");
    expect(parseFilter(new URLSearchParams("")).name).toBe("all");
  });

  it("상호 있음만: 인허가 상호가 없어도 지도 상호가 있으면 남는다", () => {
    const result = filterCandidates([candidate(), nameless, poiOnly], { name: "with" });
    expect(result.map((c) => c.id)).toEqual([candidate().id, poiOnly.id]);
  });

  it("상호 없음만: 두 곳 모두 상호가 없을 때만 남는다", () => {
    const result = filterCandidates([candidate(), nameless, poiOnly], { name: "without" });
    expect(result.map((c) => c.id)).toEqual([nameless.id]);
  });

  it("검색어로 지도 POI 상호를 찾는다", () => {
    const result = filterCandidates([candidate(), nameless, poiOnly], { query: "천씨씨커피" });
    expect(result.map((c) => c.id)).toEqual([poiOnly.id]);
  });

  it("검색어로 지도 업종도 찾는다", () => {
    const result = filterCandidates([candidate(), nameless, poiOnly], { query: "카페" });
    expect(result.map((c) => c.id)).toEqual([candidate().id, poiOnly.id]);
  });

  it("🚗 차량유입 높음만 필터를 해석하고 적용한다", () => {
    expect(parseFilter(new URLSearchParams("vehicle=high")).vehicle).toBe("high");
    expect(parseFilter(new URLSearchParams("vehicle=all")).vehicle).toBeUndefined();
    expect(parseFilter(new URLSearchParams("")).vehicle).toBeUndefined();

    const office = candidate({
      id: "4375025000104150001",
      buildingName: "성석 사무소",
      detailUseName: "사무소",
      poi: {
        status: "verified",
        matchedCount: 1,
        respondedCount: 1,
        primaryName: "성석 사무소",
        primaryCategory: "부동산",
        providers: [],
        checkedAt: "2026-11-29T00:00:00.000Z",
      },
    });

    const result = filterCandidates([candidate(), nameless, poiOnly, office], { vehicle: "high" });
    expect(result.map((c) => c.id)).toEqual([candidate().id, nameless.id, poiOnly.id]);
    expect(filterCandidates([candidate(), office], {})).toHaveLength(2);
  });

  it("적용 필터를 사람이 읽는 문구와 파일 꼬리표로 만든다", () => {
    const filter: CandidateFilter = {
      vehicle: "high",
      grades: ["high"],
      regions: ["43750"],
      name: "with",
      minScore: 40,
      query: "카페",
    };
    expect(describeCandidateFilter(filter)).toEqual([
      "🚗 차량유입 높음만",
      "지역 충청북도 진천군",
      "등급 우선 확인",
      "상호 상호 있음",
      "최소 40점",
      '검색 "카페"',
    ]);
    expect(describeCandidateFilter({})).toEqual([]);
    expect(fileNameTagOf({ vehicle: "high" })).toBe("차량유입높음");
    expect(fileNameTagOf({ name: "without" })).toBe("상호없음");
    expect(fileNameTagOf({})).toBeNull();
  });

  it("방문 기록 선택(visit=recorded + id)을 표기로 받는다", () => {
    const params = new URLSearchParams();
    params.append("visit", "recorded");
    params.append("id", "a");
    params.append("id", "b");
    const filter = parseFilter(params);
    expect(filter.visit).toBe("recorded");
    expect(filter.ids).toEqual(["a", "b"]);
    expect(describeCandidateFilter(filter)).toEqual(["📝 방문 기록 있음만 (2건)"]);
    expect(fileNameTagOf(filter)).toBe("방문기록");
    // id 없이 visit 만 오면 표기하지 않는다(서버는 방문 기록을 모른다).
    expect(describeCandidateFilter({ visit: "recorded" })).toEqual([]);
    expect(parseFilter(new URLSearchParams("")).visit).toBeUndefined();
  });
});
