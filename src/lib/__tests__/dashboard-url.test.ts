import { describe, expect, it } from "vitest";
import {
  EMPTY_DASHBOARD_FILTERS,
  dashboardFilterStateOf,
  dashboardFiltersActive,
  dashboardFiltersFromSearch,
  dashboardFiltersToQuery,
  dashboardUrlOf,
  parseDashboardFilters,
} from "../dashboard-url";

describe("대시보드 필터 ↔ 주소", () => {
  it("기본값이면 주소에 아무것도 붙이지 않는다", () => {
    expect(dashboardFiltersToQuery(EMPTY_DASHBOARD_FILTERS)).toBe("");
    expect(dashboardUrlOf("/", EMPTY_DASHBOARD_FILTERS)).toBe("/");
    expect(dashboardFiltersActive(EMPTY_DASHBOARD_FILTERS)).toBe(false);
  });

  it("모든 필터를 리포트와 같은 파라미터 이름으로 담는다", () => {
    const query = dashboardFiltersToQuery({
      regions: ["43750", "43770"],
      grades: ["medium", "high"],
      name: "with",
      vehicleHighOnly: true,
      adjacent: "jeon",
      visit: "unvisited",
      town: "43750:덕산읍",
      sort: "unvisited",
      query: "천씨",
    });
    const params = new URLSearchParams(query);
    expect(params.get("region")).toBe("43750,43770");
    expect(params.get("grade")).toBe("high,medium");
    expect(params.get("dong")).toBe("43750:덕산읍");
    expect(params.get("name")).toBe("with");
    expect(params.get("vehicle")).toBe("high");
    expect(params.get("adjacent")).toBe("jeon");
    expect(params.get("visit")).toBe("unvisited");
    expect(params.get("sort")).toBe("unvisited");
    expect(params.get("q")).toBe("천씨");
    expect(dashboardFiltersActive(parseDashboardFilters(query))).toBe(true);
  });

  it("주소를 다시 읽으면 같은 상태가 된다(왕복)", () => {
    const state = {
      regions: ["43750"],
      grades: ["high"],
      name: "without" as const,
      vehicleHighOnly: true,
      adjacent: "near" as const,
      visit: "recorded" as const,
      town: null,
      sort: "score" as const,
      query: "덕산",
    };
    expect(parseDashboardFilters(dashboardFiltersToQuery(state))).toEqual(state);
  });

  it("`?`·전체 주소·여러 번 온 값도 읽는다", () => {
    const fromSearch = dashboardFiltersFromSearch("?region=43750&grade=high&q=%EB%8D%95%EC%82%B0");
    expect(fromSearch.regions).toEqual(["43750"]);
    expect(fromSearch.grades).toEqual(["high"]);
    expect(fromSearch.query).toBe("덕산");

    const fromUrl = parseDashboardFilters("https://nongji-check.vercel.app/?region=43750,43770&adjacent=large");
    expect(fromUrl.regions).toEqual(["43750", "43770"]);
    expect(fromUrl.adjacent).toBe("large");

    const repeated = parseDashboardFilters("region=43750&region=43770&grade=low&grade=high");
    expect(repeated.regions).toEqual(["43750", "43770"]);
    expect(repeated.grades).toEqual(["high", "low"]);
  });

  it("모르는 값은 버리고 기본값으로 되돌린다", () => {
    const state = parseDashboardFilters(
      "region=&grade=최고&name=maybe&vehicle=low&adjacent=far&visit=done&sort=fast&q=%20%20",
    );
    expect(state).toEqual({
      regions: [],
      grades: [],
      name: "all",
      vehicleHighOnly: false,
      adjacent: null,
      visit: null,
      town: null,
      sort: "priority",
      query: "",
    });
  });

  it("동선은 첫 한 곳만, 나머지 값은 정리한다", () => {
    const state = parseDashboardFilters("dong=43750:덕산읍,43750:대소읍&visit=recorded");
    expect(state.town).toBe("43750:덕산읍");
    expect(state.visit).toBe("recorded");
    expect(dashboardFiltersToQuery(state)).toBe(`dong=${encodeURIComponent("43750:덕산읍")}&visit=recorded`);
  });

  it("방문 필터는 한 번에 하나만 남는다", () => {
    expect(parseDashboardFilters("visit=recorded&visit=unvisited").visit).toBe("recorded");
    expect(dashboardFiltersToQuery({ ...EMPTY_DASHBOARD_FILTERS, visit: null })).toBe("");
  });

  it("경로에 이미 쿼리가 있어도 새 쿼리로 바꾼다", () => {
    expect(dashboardUrlOf("/?region=1", EMPTY_DASHBOARD_FILTERS)).toBe("/");
    expect(dashboardUrlOf("", { ...EMPTY_DASHBOARD_FILTERS, grades: ["high"] })).toBe("/?grade=high");
  });
});

describe("dashboardFilterStateOf (화면 상태 → 주소 상태)", () => {
  it("화면의 지역·등급·현장 필터를 그대로 옮긴다", () => {
    const state = dashboardFilterStateOf({
      regions: ["43750"],
      grades: ["high", "medium"],
      name: "all",
      vehicleHighOnly: false,
      adjacent: null,
      visitOnly: false,
      unvisitedOnly: true,
      town: "43750:덕산읍",
      sort: "unvisited",
      query: "  용몽  ",
    });
    expect(state.regions).toEqual(["43750"]);
    expect(state.grades).toEqual(["high", "medium"]);
    expect(state.visit).toBe("unvisited");
    expect(state.town).toBe("43750:덕산읍");
    expect(state.sort).toBe("unvisited");
    expect(state.query).toBe("용몽");
  });

  it("방문 기록 있음만이 켜져 있으면 recorded", () => {
    const state = dashboardFilterStateOf({
      regions: [],
      grades: [],
      name: "all",
      vehicleHighOnly: false,
      adjacent: "jeon",
      visitOnly: true,
      unvisitedOnly: false,
      town: null,
      sort: "priority",
      query: "",
    });
    expect(state.visit).toBe("recorded");
    expect(state.adjacent).toBe("jeon");
  });

  it("둘 다 꺼져 있으면 visit은 null이다", () => {
    const state = dashboardFilterStateOf({
      regions: [],
      grades: [],
      name: "with",
      vehicleHighOnly: true,
      adjacent: null,
      visitOnly: false,
      unvisitedOnly: false,
      town: null,
      sort: "priority",
      query: "",
    });
    expect(state.visit).toBeNull();
    expect(state.vehicleHighOnly).toBe(true);
    expect(state.name).toBe("with");
  });
});
