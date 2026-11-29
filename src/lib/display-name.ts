import type { Candidate, PoiSummary } from "./types";
import { NO_BUILDING_NAME } from "./constants";

/**
 * 표에 보여줄 대표 상호를 정하는 규칙
 *
 * - 인허가 데이터에 상호가 있으면 그대로 대표로 쓴다 (지도 POI 상호는 보조 표기).
 * - 인허가 시점에 상호가 없었더라도(예: 건축허가 단계) 지도 POI에서 상호가 확인되면
 *   그 상호를 대표로 올린다. 신고·현장 확인은 실제 간판 상호로 하는 편이 낫기 때문이다.
 * - 둘 다 없으면 `(상호 없음)` 자리표시자를 쓴다.
 */

export type NameSource = "permit" | "poi" | "none";

export interface DisplayName {
  /** 크게 보여줄 대표 상호 */
  name: string;
  /** 대표 상호의 출처 (인허가 / 지도 POI / 없음) */
  source: NameSource;
  /** 인허가 원천 상호 (상호가 없으면 null) */
  permitName: string | null;
  /** 지도 POI 상호 (없으면 null) */
  poiName: string | null;
  /** 인허가·지도 어디에도 상호가 없는지 */
  hasName: boolean;
}

export interface NameInput {
  buildingName?: string | null;
  poi?: Pick<PoiSummary, "primaryName"> | null;
}

const COMPACT_NO_NAME = NO_BUILDING_NAME.replace(/\s+/g, "");

/** 빈 문자열·자리표시자(`(상호 없음)`)는 상호 없음으로 본다. */
export function cleanName(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (text.replace(/\s+/g, "") === COMPACT_NO_NAME) return null;
  return text;
}

/** 인허가 상호 → 지도 POI 상호 순으로 대표 상호를 고른다. */
export function resolveDisplayName(input: NameInput): DisplayName {
  const permitName = cleanName(input.buildingName);
  const poiName = cleanName(input.poi?.primaryName);

  if (permitName) {
    return { name: permitName, source: "permit", permitName, poiName, hasName: true };
  }
  if (poiName) {
    return { name: poiName, source: "poi", permitName: null, poiName, hasName: true };
  }
  return { name: NO_BUILDING_NAME, source: "none", permitName: null, poiName: null, hasName: false };
}

/** 지도 POI 상호만 있어도 '상호 있음'으로 본다. */
export function hasBuildingName(input: NameInput): boolean {
  return resolveDisplayName(input).hasName;
}

export type NameFilter = "all" | "with" | "without";

export const NAME_FILTER_OPTIONS: ReadonlyArray<{ value: NameFilter; label: string }> = [
  { value: "all", label: "전체" },
  { value: "with", label: "상호 있음만" },
  { value: "without", label: "상호 없음만" },
];

export const NAME_FILTER_LABEL: Record<NameFilter, string> = {
  all: "전체",
  with: "상호 있음",
  without: "상호 없음",
};

/** URL 쿼리(`name=with|without`)를 필터 값으로 해석한다. */
export function parseNameFilter(raw: string | null | undefined): NameFilter {
  const text = (raw ?? "").trim().toLowerCase();
  if (text === "with" || text === "named" || text === "has" || text === "1" || text === "true") return "with";
  if (text === "without" || text === "unnamed" || text === "none" || text === "0" || text === "false") return "without";
  return "all";
}

export function matchesNameFilter(candidate: NameInput, filter: NameFilter | undefined): boolean {
  if (!filter || filter === "all") return true;
  const named = hasBuildingName(candidate);
  return filter === "with" ? named : !named;
}

export type SearchableCandidate = NameInput & {
  address?: string | null;
  jibun?: string | null;
  legalDongName?: string | null;
  sigunguName?: string | null;
  pnu?: string | null;
  mainUseName?: string | null;
  detailUseName?: string | null;
  poi?: Pick<PoiSummary, "primaryName" | "primaryCategory"> | null;
};

/** 검색어 매칭용 문자열: 인허가 상호 + 지도 POI 상호·업종 + 주소·지번·PNU·용도 */
export function candidateSearchText(candidate: SearchableCandidate): string {
  const display = resolveDisplayName(candidate);
  return [
    display.permitName,
    display.poiName,
    candidate.poi?.primaryCategory,
    candidate.address,
    candidate.jibun,
    candidate.legalDongName,
    candidate.sigunguName,
    candidate.pnu,
    candidate.mainUseName,
    candidate.detailUseName,
  ]
    .filter((value): value is string => Boolean(value && String(value).trim()))
    .join(" ")
    .toLowerCase();
}

/** 후보의 대표 상호 (Candidate 전용 축약) */
export function displayNameOf(candidate: Pick<Candidate, "buildingName" | "poi">): DisplayName {
  return resolveDisplayName(candidate);
}
