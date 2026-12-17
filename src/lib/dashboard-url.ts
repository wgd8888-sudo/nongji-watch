/**
 * 대시보드 필터를 주소(URL 쿼리)에 담아 두는 규칙.
 *
 * 현장에서 후보를 하나씩 보다가 새로고침하거나 `/reports`에 다녀와도 보던 조건(등급·지역·동선·
 * 인접 정황·차량유입·방문/미확인·정렬·검색어)이 그대로 남아 있게 한다.
 *
 * - 파라미터 이름은 이미 `/reports`·`/api/export`가 쓰는 것과 같다
 *   (`region`, `grade`, `dong`, `name`, `vehicle`, `adjacent`, `visit`, `sort`, `q`).
 *   그래서 대시보드 주소를 그대로 리포트 링크에 붙여도 같은 목록이 열린다.
 * - 값이 기본값이면 파라미터를 쓰지 않는다(주소가 길어지지 않게).
 * - 모르는 값은 버리고 기본값으로 되돌린다(잘못된 링크로 화면이 깨지지 않게).
 * - 서버 호출·과금 없음: 순수 함수만 둔다.
 */

import { parseNameFilter, type NameFilter } from "./display-name";
import { parseAdjacentFilter, type AdjacentFilter } from "./adjacent-risk";
import { parseFieldSortMode, parseTownKeys, type FieldSortMode } from "./field-plan";

/** 대시보드가 주소에 남기는 필터 상태 */
export interface DashboardFilterState {
  /** 지역(시군구 코드) — 비어 있으면 전체 */
  regions: string[];
  /** 등급 — 비어 있으면 전체 */
  grades: string[];
  name: NameFilter;
  vehicleHighOnly: boolean;
  adjacent: AdjacentFilter | null;
  /** 방문 기록 있음만 / 미확인만 (브라우저 기록 기준) */
  visit: "recorded" | "unvisited" | null;
  /** 동선(읍면) 키 — 한 곳만 고른다 */
  town: string | null;
  sort: FieldSortMode;
  query: string;
}

export const EMPTY_DASHBOARD_FILTERS: DashboardFilterState = {
  regions: [],
  grades: [],
  name: "all",
  vehicleHighOnly: false,
  adjacent: null,
  visit: null,
  town: null,
  sort: "priority",
  query: "",
};

const GRADE_VALUES = ["high", "medium", "low"] as const;

function splitList(raw: string | null | undefined): string[] {
  const text = (raw ?? "").trim();
  if (!text) return [];
  return [...new Set(text.split(",").map((item) => item.trim()).filter(Boolean))];
}

/** 값을 하나만 받는 칸 — 같은 이름이 여러 번 오면 첫 값을 쓴다 */
function firstValue(params: URLSearchParams, key: string): string | null {
  const values = params.getAll(key);
  return values.length > 0 ? values[0] : null;
}

/**
 * 주소(쿼리 문자열 또는 URLSearchParams)를 필터 상태로 해석한다.
 * `?`·전체 주소가 들어와도 쿼리 부분만 본다.
 */
export function parseDashboardFilters(
  input: string | URLSearchParams | null | undefined,
): DashboardFilterState {
  let params: URLSearchParams;
  if (input instanceof URLSearchParams) {
    params = input;
  } else {
    const raw = (input ?? "").trim();
    const queryIndex = raw.indexOf("?");
    const query = queryIndex >= 0 ? raw.slice(queryIndex + 1) : raw;
    params = new URLSearchParams(query.replace(/^#/, ""));
  }

  const regions = splitList(params.getAll("region").join(","));
  const grades = splitList(params.getAll("grade").join(",")).filter((grade) =>
    (GRADE_VALUES as readonly string[]).includes(grade.toLowerCase()),
  );
  // 등급 순서는 화면 버튼 순서(high → medium → low)로 맞춘다.
  const normalizedGrades = GRADE_VALUES.filter((grade) => grades.some((item) => item.toLowerCase() === grade));

  const town = parseTownKeys(params.getAll("dong").join(","))[0] ?? null;
  const visitRaw = (firstValue(params, "visit") ?? "").trim().toLowerCase();
  const visit: DashboardFilterState["visit"] =
    visitRaw === "recorded" ? "recorded" : visitRaw === "unvisited" ? "unvisited" : null;
  const vehicleRaw = (firstValue(params, "vehicle") ?? "").trim().toLowerCase();

  return {
    regions,
    grades: [...normalizedGrades],
    name: parseNameFilter(firstValue(params, "name")),
    vehicleHighOnly: vehicleRaw === "high" || vehicleRaw === "1" || vehicleRaw === "true",
    adjacent: parseAdjacentFilter(firstValue(params, "adjacent")),
    visit,
    town,
    sort: parseFieldSortMode(firstValue(params, "sort")),
    query: (firstValue(params, "q") ?? "").trim(),
  };
}

/** 대시보드 화면의 필터 상태(버튼·선택 칸) — 주소 상태로 옮길 원본 */
export interface DashboardUiFilters {
  regions: readonly string[];
  grades: readonly string[];
  name: NameFilter;
  vehicleHighOnly: boolean;
  adjacent: AdjacentFilter | null;
  /** 현장: 방문 기록 있음만 */
  visitOnly: boolean;
  /** 현장: 미확인만 (방문 기록 있음만과 서로 배타) */
  unvisitedOnly: boolean;
  town: string | null;
  sort: FieldSortMode;
  query: string;
}

/**
 * 화면 필터를 주소 상태로 옮긴다.
 * 방문 기록 있음만 · 미확인만은 하나의 `visit` 값으로 합치고(둘 다 꺼져 있으면 null),
 * 검색어는 앞뒤 공백을 지운다.
 */
export function dashboardFilterStateOf(ui: DashboardUiFilters): DashboardFilterState {
  const grades = GRADE_VALUES.filter((grade) => ui.grades.includes(grade));
  const visit: DashboardFilterState["visit"] = ui.visitOnly ? "recorded" : ui.unvisitedOnly ? "unvisited" : null;
  return {
    regions: [...new Set(ui.regions.filter(Boolean))],
    grades: [...grades],
    name: ui.name,
    vehicleHighOnly: Boolean(ui.vehicleHighOnly),
    adjacent: ui.adjacent ?? null,
    visit,
    town: ui.town || null,
    sort: ui.sort,
    query: ui.query.trim(),
  };
}

/** 전체 주소(`window.location.search`)에서 필터 상태를 읽는다 */
export function dashboardFiltersFromSearch(search: string | null | undefined): DashboardFilterState {
  return parseDashboardFilters(search ?? "");
}

/**
 * 필터 상태를 쿼리 문자열로 만든다 (`?` 없이, 기본값이면 빈 문자열).
 * 순서는 리포트 링크와 같다 — region · grade · dong · name · vehicle · adjacent · visit · sort · q.
 */
export function dashboardFiltersToQuery(state: DashboardFilterState): string {
  const params = new URLSearchParams();
  if (state.regions.length > 0) params.set("region", state.regions.join(","));
  if (state.grades.length > 0) {
    params.set("grade", GRADE_VALUES.filter((grade) => state.grades.includes(grade)).join(","));
  }
  if (state.town) params.set("dong", state.town);
  if (state.name !== "all") params.set("name", state.name);
  if (state.vehicleHighOnly) params.set("vehicle", "high");
  if (state.adjacent) params.set("adjacent", state.adjacent);
  if (state.visit) params.set("visit", state.visit);
  if (state.sort !== "priority") params.set("sort", state.sort);
  if (state.query.trim()) params.set("q", state.query.trim());
  return params.toString();
}

/** 주소에 남길 만한 필터가 하나라도 걸려 있는가 (필터 초기화 버튼 표시용) */
export function dashboardFiltersActive(state: DashboardFilterState): boolean {
  return dashboardFiltersToQuery(state).length > 0;
}

/** 필터 상태를 담은 대시보드 주소 (`/` → `/` 또는 `/?region=43750`) */
export function dashboardUrlOf(pathname: string, state: DashboardFilterState): string {
  const base = (pathname || "/").split("?")[0] || "/";
  const query = dashboardFiltersToQuery(state);
  return query ? `${base}?${query}` : base;
}
