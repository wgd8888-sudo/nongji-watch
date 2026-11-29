import type { Candidate } from "../types";
import { candidateSearchText, matchesNameFilter, parseNameFilter, type NameFilter } from "../display-name";

export interface CandidateFilter {
  regions?: string[];
  grades?: string[];
  statuses?: string[];
  query?: string;
  minScore?: number;
  ids?: string[];
  /** 상호 유무 필터: 전체 / 상호 있음만 / 상호 없음만 */
  name?: NameFilter;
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

  return {
    regions: list("region"),
    grades: list("grade"),
    statuses: list("status"),
    query: query || undefined,
    minScore: Number.isFinite(minScore) ? minScore : undefined,
    ids: list("id"),
    name,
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
