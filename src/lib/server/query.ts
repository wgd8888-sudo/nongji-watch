import type { Candidate } from "../types";
import { GRADE_LABEL, DATA_STATUS_LABEL } from "../constants";
import { NAME_FILTER_LABEL, candidateSearchText, matchesNameFilter, parseNameFilter, type NameFilter } from "../display-name";
import { vehicleProfileOf } from "../priority";
import { regionLabel } from "../config/regions";
import type { DataStatus } from "../types";
import {
  fieldSortLabelOf,
  parseFieldSortMode,
  townFileNameTag,
  townKeyOf,
  townLabelOfKey,
  type FieldSortMode,
} from "../field-plan";
import {
  adjacentFilterLabelOf,
  adjacentFilterTagOf,
  matchesAdjacentFilter,
  parseAdjacentFilter,
  type AdjacentFilter,
} from "../adjacent-risk";

export interface CandidateFilter {
  regions?: string[];
  grades?: string[];
  statuses?: string[];
  query?: string;
  minScore?: number;
  ids?: string[];
  /** 상호 유무 필터: 전체 / 상호 있음만 / 상호 없음만 */
  name?: NameFilter;
  /** 차량유입 필터: high = 🚗 차량유입 높음만 */
  vehicle?: "high";
  /**
   * 브라우저에 저장된 방문 기록 기준 선택 — id 목록과 함께 왔을 때만 표기에 쓴다.
   * recorded = 📝 방문 기록 있음만 · unvisited = 🎯 미확인만(방문 기록 없는 후보)
   */
  visit?: "recorded" | "unvisited";
  /** 동선(읍면) 필터 — `시군구코드:읍면이름` 키 목록 */
  towns?: string[];
  /** 목록 정렬 — priority(기본) · unvisited(미확인·고득점) · score(점수 높은 순) */
  sort?: FieldSortMode;
  /** 인접 농지 정황 필터 — jeon(전 인접) · near(경계 10m 이내) · large(대규모 1,000㎡↑) */
  adjacent?: AdjacentFilter;
}

export function parseFilter(searchParams: URLSearchParams): CandidateFilter {
  const list = (key: string): string[] | undefined => {
    const values = searchParams.getAll(key).flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean);
    return values.length > 0 ? values : undefined;
  };

  const minScoreRaw = searchParams.get("minScore");
  const minScore = minScoreRaw !== null && minScoreRaw.trim() !== "" ? Number(minScoreRaw) : undefined;
  const query = searchParams.get("q")?.trim();
  const name = parseNameFilter(searchParams.get("name"));
  const vehicleRaw = (searchParams.get("vehicle") ?? "").trim().toLowerCase();
  const visitRaw = (searchParams.get("visit") ?? "").trim().toLowerCase();
  const visit =
    visitRaw === "recorded" ? "recorded" : visitRaw === "unvisited" ? "unvisited" : undefined;
  const towns = list("dong");
  const sortRaw = searchParams.get("sort");
  const sort = sortRaw === null || !sortRaw.trim() ? undefined : parseFieldSortMode(sortRaw);
  const adjacent = parseAdjacentFilter(searchParams.get("adjacent"));

  return {
    regions: list("region"),
    grades: list("grade"),
    statuses: list("status"),
    query: query || undefined,
    minScore: Number.isFinite(minScore) ? minScore : undefined,
    ids: list("id"),
    name,
    vehicle: vehicleRaw === "high" ? "high" : undefined,
    visit,
    towns,
    sort,
    adjacent: adjacent ?? undefined,
  };
}

export function filterCandidates(candidates: Candidate[], filter: CandidateFilter): Candidate[] {
  return candidates.filter((candidate) => {
    if (filter.regions && filter.regions.length > 0 && !filter.regions.includes(candidate.sigunguCode)) {
      return false;
    }
    if (filter.grades && filter.grades.length > 0 && !filter.grades.includes(candidate.score.grade)) {
      return false;
    }
    if (filter.statuses && filter.statuses.length > 0 && !filter.statuses.includes(candidate.poi.status)) {
      return false;
    }
    if (!matchesNameFilter(candidate, filter.name)) {
      return false;
    }
    if (filter.vehicle === "high" && vehicleProfileOf(candidate).tier !== "high") {
      return false;
    }
    if (filter.towns && filter.towns.length > 0 && !filter.towns.includes(townKeyOf(candidate))) {
      return false;
    }
    if (filter.adjacent && !matchesAdjacentFilter(candidate, filter.adjacent)) {
      return false;
    }
    if (filter.minScore !== undefined && candidate.score.score < filter.minScore) {
      return false;
    }
    if (filter.ids && filter.ids.length > 0 && !filter.ids.includes(candidate.id)) {
      return false;
    }
    if (filter.query) {
      const haystack = candidateSearchText(candidate);
      if (!haystack.includes(filter.query.toLowerCase())) return false;
    }
    return true;
  });
}

/**
 * 적용된 필터를 사람이 읽는 문구로 바꾼다.
 * 리포트 머리말·파일 이름에 넣어, 현장에서 어떤 조건의 목록인지 바로 알 수 있게 한다.
 */
export function describeCandidateFilter(filter: CandidateFilter): string[] {
  const parts: string[] = [];
  if (filter.vehicle === "high") parts.push("🚗 차량유입 높음만");
  if (filter.regions && filter.regions.length > 0) {
    parts.push(`지역 ${filter.regions.map((code) => regionLabel(code)).join("·")}`);
  }
  if (filter.grades && filter.grades.length > 0) {
    parts.push(
      `등급 ${filter.grades.map((grade) => GRADE_LABEL[grade as keyof typeof GRADE_LABEL] ?? grade).join("·")}`,
    );
  }
  if (filter.statuses && filter.statuses.length > 0) {
    parts.push(
      `지도검증 ${filter.statuses.map((status) => DATA_STATUS_LABEL[status as DataStatus] ?? status).join("·")}`,
    );
  }
  if (filter.towns && filter.towns.length > 0) {
    parts.push(`동선 ${filter.towns.map((key) => townLabelOfKey(key)).join("·")}`);
  }
  if (filter.adjacent) {
    const label = adjacentFilterLabelOf(filter.adjacent);
    if (label) parts.push(`인접 ${label}`);
  }
  if (filter.name && filter.name !== "all") parts.push(`상호 ${NAME_FILTER_LABEL[filter.name]}`);
  if (filter.minScore !== undefined) parts.push(`최소 ${filter.minScore}점`);
  if (filter.query) parts.push(`검색 "${filter.query}"`);
  if (filter.ids && filter.ids.length > 0) {
    // 방문 기록은 브라우저에만 있으므로 화면이 넘긴 ID 목록이 곲 그 목록이다.
    parts.push(
      filter.visit === "recorded"
        ? `📝 방문 기록 있음만 (${filter.ids.length}건)`
        : filter.visit === "unvisited"
          ? `🎯 미확인만 (${filter.ids.length}건)`
          : `선택 ${filter.ids.length}건`,
    );
  }
  if (filter.sort && filter.sort !== "priority") parts.push(`정렬 ${fieldSortLabelOf(filter.sort)}`);
  return parts;
}

/** 파일 이름에 쓸 짧은 필터 꼬리표 (예: 차량유입높음) */
export function fileNameTagOf(filter: CandidateFilter): string | null {
  const tags: string[] = [];
  if (filter.vehicle === "high") tags.push("차량유입높음");
  if (filter.grades && filter.grades.length === 1) {
    const label = GRADE_LABEL[filter.grades[0] as keyof typeof GRADE_LABEL];
    if (label) tags.push(label.replace(/\s+/g, ""));
  }
  if (filter.towns && filter.towns.length === 1) tags.push(townFileNameTag(townLabelOfKey(filter.towns[0])));
  const adjacentTag = adjacentFilterTagOf(filter.adjacent);
  if (adjacentTag) tags.push(adjacentTag);
  if (filter.name && filter.name !== "all") tags.push(filter.name === "with" ? "상호있음" : "상호없음");
  if (filter.visit === "recorded" && filter.ids && filter.ids.length > 0) tags.push("방문기록");
  if (filter.visit === "unvisited" && filter.ids && filter.ids.length > 0) tags.push("미확인");
  return tags.length > 0 ? tags.join("_") : null;
}
