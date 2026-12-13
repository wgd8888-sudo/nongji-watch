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

  it("미확인만(visit=unvisited + id)도 같은 방식으로 받는다", () => {
    const params = new URLSearchParams();
    params.append("visit", "unvisited");
    params.append("id", "a");
    const filter = parseFilter(params);
    expect(filter.visit).toBe("unvisited");
    expect(describeCandidateFilter(filter)).toEqual(["🎯 미확인만 (1건)"]);
    expect(fileNameTagOf(filter)).toBe("미확인");
    expect(parseFilter(new URLSearchParams("visit=other")).visit).toBeUndefined();
  });

  it("동선(dong) 필터를 해석해 같은 읍면만 남긴다", () => {
    // 후보의 주소에는 읍면이 있고 법정동명은 리 이름만 온다 — 주소에서 읍면을 찾아 묶는다.
    const deoksan = candidate({
      id: "deoksan",
      legalDongName: "용몽리",
      legalDongCode: "4375025330",
      address: "충청북도 진천군 덕산읍 용몽리 379번지",
    });
    const jincheon = candidate({
      id: "jincheon",
      legalDongName: "읍내리",
      legalDongCode: "4375025024",
      address: "충청북도 진천군 진천읍 읍내리 324-1번지",
    });

    const filter = parseFilter(new URLSearchParams("dong=43750:덕산읍"));
    expect(filter.towns).toEqual(["43750:덕산읍"]);
    expect(filterCandidates([deoksan, jincheon], filter).map((c) => c.id)).toEqual(["deoksan"]);
    expect(filterCandidates([deoksan, jincheon], {})).toHaveLength(2);

    // 여러 동선을 콤마로 넘길 수 있다.
    const both = parseFilter(new URLSearchParams("dong=43750:덕산읍,43750:진천읍"));
    expect(both.towns).toEqual(["43750:덕산읍", "43750:진천읍"]);
    expect(filterCandidates([deoksan, jincheon], both)).toHaveLength(2);

    expect(describeCandidateFilter({ towns: ["43750:덕산읍"] })).toEqual(["동선 덕산읍"]);
    expect(fileNameTagOf({ towns: ["43750:덕산읍"] })).toBe("덕산읍");
    expect(fileNameTagOf({ towns: ["43750:덕산읍", "43750:진천읍"] })).toBeNull();
  });

  it("정렬(sort) 파라미터를 읽고 표기한다", () => {
    expect(parseFilter(new URLSearchParams("sort=unvisited")).sort).toBe("unvisited");
    expect(parseFilter(new URLSearchParams("sort=score")).sort).toBe("score");
    expect(parseFilter(new URLSearchParams("sort=???")).sort).toBe("priority");
    expect(parseFilter(new URLSearchParams("")).sort).toBeUndefined();
    expect(describeCandidateFilter({ sort: "priority" })).toEqual([]);
    expect(describeCandidateFilter({ sort: "unvisited" })).toEqual(["정렬 미확인 · 고득점"]);
  });

  it("인접 농지 정황(adjacent) 필터를 해석하고 적용한다", () => {
    const jeonNear = candidate({
      id: "jeon-near",
      farmlands: [
        {
          pnu: "4375025330101060002",
          legalDongCode: "4375025330",
          legalDongName: "용몽리",
          jibun: "106-2",
          jimok: "전",
          areaM2: 1600,
          distanceM: 4,
          sourceStatus: "verified",
        },
      ],
    });
    const dapFar = candidate({
      id: "dap-far",
      farmlands: [
        {
          pnu: "4375025330101070001",
          legalDongCode: "4375025330",
          legalDongName: "용몽리",
          jibun: "107-1",
          jimok: "답",
          areaM2: 400,
          distanceM: 22,
          sourceStatus: "verified",
        },
      ],
    });

    expect(parseFilter(new URLSearchParams("adjacent=jeon")).adjacent).toBe("jeon");
    expect(parseFilter(new URLSearchParams("adjacent=near")).adjacent).toBe("near");
    expect(parseFilter(new URLSearchParams("adjacent=large")).adjacent).toBe("large");
    expect(parseFilter(new URLSearchParams("adjacent=all")).adjacent).toBeUndefined();
    expect(parseFilter(new URLSearchParams("")).adjacent).toBeUndefined();

    expect(filterCandidates([jeonNear, dapFar], { adjacent: "jeon" }).map((c) => c.id)).toEqual(["jeon-near"]);
    expect(filterCandidates([jeonNear, dapFar], { adjacent: "near" }).map((c) => c.id)).toEqual(["jeon-near"]);
    expect(filterCandidates([jeonNear, dapFar], { adjacent: "large" }).map((c) => c.id)).toEqual(["jeon-near"]);
    expect(filterCandidates([jeonNear, dapFar], {})).toHaveLength(2);

    expect(describeCandidateFilter({ adjacent: "jeon" })).toEqual(["인접 전(밭)"]);
    expect(describeCandidateFilter({ adjacent: "near" })).toEqual(["인접 경계 10m 이내"]);
    expect(fileNameTagOf({ adjacent: "jeon" })).toBe("전인접");
    expect(fileNameTagOf({ adjacent: "large" })).toBe("대규모");
    expect(fileNameTagOf({ adjacent: "near", towns: ["43750:덕산읍"] })).toBe("덕산읍_경계10m");
  });
});
