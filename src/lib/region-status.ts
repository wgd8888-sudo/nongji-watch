import type { Candidate, RegionSyncView } from "./types";
import { cacheWindowOf, type CacheWindow } from "./sync-status";

/**
 * 대시보드 “지역 칩 ↔ 지역 수집 상태”를 한 곳에서 맞추는 순수 함수 모음.
 *
 * 화면에는 지역이 세 곳에서 온다.
 * - 설정(`/api/config`)의 시군구 목록
 * - 이미 수집된 후보의 시군구
 * - 위치 조회(`NearbyRegionPicker`)로 확인된 시군구
 * 그리고 수집 상태는 `/api/pipeline`(GET)의 시군구 캐시 기록에서 온다.
 *
 * 이 파일은 이 셋을 **한 줄의 지역 행(row)** 으로 합쳐,
 *  · 지역 칩에 붙는 짧은 상태(캐시 남은 시간·수집 가능·후보 0건)
 *  · 상태 줄의 정렬(선택 지역 → 후보 있는 지역 → 후보 0건 지역)
 *  · 선택 지역만 모아 수집하는 동작에 필요한 코드 목록
 * 을 계산한다. 외부 호출·저장 없음(시각 계산과 문자열만).
 *
 * 후보 0건 지역은 **화면에서 구분해 보여 주기만** 한다 — 캐시 기록·후보를 지우지 않는다.
 */

export interface RegionOptionLike {
  code: string;
  name: string;
  sido?: string;
}

export interface RegionSyncRow {
  code: string;
  name: string;
  sido?: string;
  /** 지금 받아 둔 후보 중 이 시군구 건수 */
  candidateCount: number;
  /** 이 시군구의 수집 캐시 상태 (수집 기록이 없으면 null — 아직 한 번도 수집하지 않음) */
  window: CacheWindow | null;
  /** 지역 필터에 선택되어 있는가 */
  selected: boolean;
  /** 후보가 한 건도 없는 지역 */
  empty: boolean;
  /** 후보 0건인데 수집 기록이 남아 있는 지역 — “이전 지역 흔적” */
  trace: boolean;
  /** 지역 칩 옆에 붙는 짧은 상태 문구 (없으면 null) */
  chipNote: string | null;
}

export interface RegionSyncSummary {
  rows: RegionSyncRow[];
  /** 지역 필터에 선택된 지역 수 (0이면 전체 보기) */
  selectedCount: number;
  /** 선택 지역에 속한 후보 합계 (선택이 없으면 전체 후보 합계) */
  selectedCandidates: number;
  /** 선택 지역 중 지금 바로 수집할 수 있는 곳 수 */
  runnableSelected: number;
  /** 후보 0건 지역 수 */
  emptyCount: number;
  /** 그중 수집 기록이 남은 “이전 지역 흔적” 수 */
  traceCount: number;
  /** 캐시가 유효해 다음 수집까지 기다리는 지역 수 */
  cachedCount: number;
}

/** 캐시 상태 → 지역 칩에 붙일 짧은 문구 */
export function regionChipNoteOf(window: CacheWindow | null, empty: boolean): string | null {
  // 수집 기록이 없으면 “수집 전”이 먼저다(아직 돌려 보지 않은 지역을 ‘후보 0’으로 오해하지 않게).
  if (!window) return "수집 전";
  if (empty) return "후보 0";
  switch (window.state) {
    case "never":
      return "수집 전";
    case "running":
      return "수집 중";
    case "fresh":
    case "expiring":
      return `${window.remainingText} 남음`;
    case "expired":
      return "수집 가능";
    case "cooldown":
      return "재시도 대기";
    case "error":
      return "수집 실패";
    default:
      return null;
  }
}

/** 후보 목록 → 시군구별 후보 수 */
export function candidateCountsByRegion(
  candidates: readonly Pick<Candidate, "sigunguCode">[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const candidate of candidates) {
    const code = typeof candidate.sigunguCode === "string" ? candidate.sigunguCode.trim() : "";
    if (!code) continue;
    counts[code] = (counts[code] ?? 0) + 1;
  }
  return counts;
}

export interface BuildRegionRowsInput {
  /** `/api/pipeline`(GET)의 시군구 캐시 기록 */
  syncRegions: readonly RegionSyncView[];
  /** 화면이 아는 시군구 목록 (설정·후보·위치 조회) */
  options: readonly RegionOptionLike[];
  /** 지금 지역 필터에 선택된 코드 (빈 배열 = 전체 보기) */
  selected: readonly string[];
  /** 시군구별 후보 수 (`candidateCountsByRegion`) */
  candidateCounts: Record<string, number>;
  nowMs: number;
  ttlMs: number;
  /** 동시 실행 락(기본 3분) — 넘긴 ‘수집 중’ 기록은 중단된 실행으로 본다 */
  lockMs?: number;
}

/**
 * 시군구 목록·캐시 기록·후보 수를 합쳐 지역 행을 만든다.
 * 같은 코드가 여러 출처에 있어도 한 행으로 합치고, 표시 이름은 설정 > 캐시 기록 > 코드 순으로 쓴다.
 */
export function buildRegionSyncRows(input: BuildRegionRowsInput): RegionSyncSummary {
  const { syncRegions, options, selected, candidateCounts, nowMs, ttlMs, lockMs } = input;

  const names = new Map<string, RegionOptionLike>();
  const remember = (option: RegionOptionLike) => {
    const code = typeof option.code === "string" ? option.code.trim() : "";
    if (!code) return;
    const existing = names.get(code);
    if (existing && existing.name && existing.name !== code) return;
    names.set(code, { code, name: option.name || existing?.name || code, sido: option.sido ?? existing?.sido });
  };
  for (const option of options) remember(option);

  const syncByCode = new Map<string, RegionSyncView>();
  for (const view of syncRegions) {
    const code = typeof view.sigunguCd === "string" ? view.sigunguCd.trim() : "";
    if (!code) continue;
    syncByCode.set(code, view);
    remember({ code, name: view.regionName || code });
  }
  for (const code of Object.keys(candidateCounts)) {
    if (!code) continue;
    remember({ code, name: names.get(code)?.name ?? code });
  }

  const selectedSet = new Set(selected);
  const rows: RegionSyncRow[] = [];
  for (const [code, meta] of names) {
    const view = syncByCode.get(code) ?? null;
    const window = view
      ? cacheWindowOf({ view, nowMs, ttlMs, lockMs })
      : null;
    const candidateCount = candidateCounts[code] ?? 0;
    const empty = candidateCount === 0;
    rows.push({
      code,
      name: meta.name || code,
      sido: meta.sido,
      candidateCount,
      window,
      selected: selectedSet.has(code),
      empty,
      trace: empty && view !== null,
      chipNote: regionChipNoteOf(window, empty),
    });
  }

  // 정렬: 선택 지역(선택한 순서) → 후보 있는 지역(후보 많은 순) → 후보 0건 지역(이름 순).
  const selectedOrder = new Map(selected.map((code, index) => [code, index]));
  rows.sort((a, b) => {
    if (a.selected !== b.selected) return a.selected ? -1 : 1;
    if (a.selected && b.selected) {
      return (selectedOrder.get(a.code) ?? 0) - (selectedOrder.get(b.code) ?? 0);
    }
    if (a.empty !== b.empty) return a.empty ? 1 : -1;
    if (!a.empty && a.candidateCount !== b.candidateCount) return b.candidateCount - a.candidateCount;
    if (a.trace !== b.trace) return a.trace ? 1 : -1;
    return a.name.localeCompare(b.name, "ko");
  });

  const selectedRows = rows.filter((row) => row.selected);
  const scope = selectedRows.length > 0 ? selectedRows : rows;
  return {
    rows,
    selectedCount: selectedRows.length,
    selectedCandidates: scope.reduce((sum, row) => sum + row.candidateCount, 0),
    runnableSelected: selectedRows.filter((row) => row.window?.runnable).length,
    emptyCount: rows.filter((row) => row.empty).length,
    traceCount: rows.filter((row) => row.trace).length,
    cachedCount: rows.filter((row) => row.window?.state === "fresh" || row.window?.state === "expiring").length,
  };
}

/**
 * 후보 0건 지역 중 “수집 기록만 남은 곳(trace)”을 숨길 때 화면에 남길 행.
 * 후보가 있는 지역과 아직 한 번도 수집하지 않은 지역(수집 전)은 항상 보인다.
 */
export function visibleRegionRows(
  rows: readonly RegionSyncRow[],
  options: { showTraces?: boolean } = {},
): RegionSyncRow[] {
  if (options.showTraces) return [...rows];
  return rows.filter((row) => !row.trace);
}

/**
 * 지금 수집할 수 있는 지역 코드.
 * `selectedOnly` 면 지역 필터에 선택된 지역만 고른다(빈 선택 = 전체).
 */
export function runnableRegionCodes(
  rows: readonly RegionSyncRow[],
  options: { selectedOnly?: boolean } = {},
): string[] {
  return rows
    .filter((row) => row.window?.runnable === true)
    .filter((row) => (options.selectedOnly ? row.selected : true))
    .map((row) => row.code);
}

/**
 * 지역 하나를 수집한 뒤 목록에서도 보이게 하려고 필터에 더한다.
 * 필터가 비어 있으면(전체 보기) 이미 다 보이므로 그대로 둔다.
 */
export function ensureRegionSelected(selected: readonly string[], code: string): string[] {
  const target = typeof code === "string" ? code.trim() : "";
  if (!target) return [...selected];
  if (selected.length === 0) return [];
  return selected.includes(target) ? [...selected] : [...selected, target];
}

/** 실행 지역 목록에 코드를 더한다(이미 있으면 그대로) — 지역별 ‘수집’이 다른 실행 지역을 지우지 않게 */
export function ensureRegionInRun(runRegions: readonly string[], code: string): string[] {
  const target = typeof code === "string" ? code.trim() : "";
  if (!target) return [...runRegions];
  return runRegions.includes(target) ? [...runRegions] : [...runRegions, target];
}

/** 지역 상태 줄 머리에 붙는 요약 문구 */
export function regionSummaryText(summary: RegionSyncSummary): string {
  const parts: string[] = [];
  parts.push(summary.selectedCount > 0 ? `선택 ${summary.selectedCount}곳` : `전체 ${summary.rows.length}곳`);
  parts.push(`후보 ${summary.selectedCandidates}건`);
  if (summary.selectedCount > 0) {
    if (summary.runnableSelected > 0) parts.push(`지금 수집 가능 ${summary.runnableSelected}`);
    const selectedCached = summary.rows.filter(
      (row) => row.selected && (row.window?.state === "fresh" || row.window?.state === "expiring"),
    ).length;
    if (selectedCached > 0) parts.push(`캐시 ${selectedCached}`);
  } else {
    const runnable = summary.rows.filter((row) => row.window?.runnable).length;
    if (runnable > 0) parts.push(`수집 가능 ${runnable}`);
    if (summary.cachedCount > 0) parts.push(`캐시 ${summary.cachedCount}`);
    if (summary.traceCount > 0) parts.push(`후보 0건 ${summary.traceCount}`);
  }
  return parts.join(" · ");
}

/**
 * 후보 0건 지역 안내 문구 — “데이터는 그대로 두고 화면에서만 구분한다”를 분명히 적는다.
 */
export function emptyRegionNoteText(count: number): string {
  if (count <= 0) return "";
  return `후보 0건 지역 ${count}곳 — 이전 조회 흔적입니다. 기록은 지우지 않고 화면에서만 구분해 보여 줍니다.`;
}
