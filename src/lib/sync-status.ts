import type { RegionSyncView } from "./types";

/**
 * 시군구 수집 캐시 상태를 화면용 문구·진행률로 바꾸는 순수 함수 모음.
 *
 * `/api/pipeline`(GET)은 시군구별 마지막 수집 시각·다음 수집 가능 시각만 돌려준다.
 * 화면에서는 “캐시가 얼마나 남았는지 · 지금 수집할 수 있는지 · 실패했다면 언제 다시 되는지”가
 * 바로 보여야 하므로, 시간 계산과 안내 문구를 한 곳에 모아 대시보드와 파이프라인 화면이 같이 쓴다.
 * (외부 호출 없음 · 시각 계산만 하므로 어디서든 안전하게 부를 수 있다)
 */

export type CacheState = "never" | "running" | "fresh" | "expiring" | "expired" | "cooldown" | "error";

export const CACHE_STATE_LABEL: Record<CacheState, string> = {
  never: "수집 이력 없음",
  running: "수집 중",
  fresh: "캐시 유효",
  expiring: "캐시 만료 임박",
  expired: "캐시 만료 · 수집 가능",
  cooldown: "실패 후 재시도 대기",
  error: "수집 실패",
};

export interface CacheWindow {
  state: CacheState;
  label: string;
  /** 만료(또는 재시도)까지 남은 ms — 지났으면 음수 */
  remainingMs: number;
  /** “3시간 20분” 형태 (지났으면 “0분”) */
  remainingText: string;
  /** 캐시 유효 구간에서 지난 비율 0~1 (진행 바) */
  progress: number;
  /** 지금 바로 수집할 수 있는 상태인가 */
  runnable: boolean;
  /** 화면에 띄울 안내 한 줄 */
  note: string;
}

/** ms → 사람이 읽는 기간 (“1시간 20분” · “12분” · “40초”) */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0분";
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}초`;
  const totalMinutes = Math.round(totalSeconds / 60);
  if (totalMinutes < 60) return `${totalMinutes}분`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours}시간 ${minutes}분` : `${hours}시간`;
}

/** 캐시 만료가 “임박”한 기준 — 남은 시간이 TTL의 15%(최대 1시간) 이하일 때 */
export function expiringThresholdMs(ttlMs: number): number {
  const safeTtl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : 24 * 60 * 60 * 1000;
  return Math.min(safeTtl * 0.15, 60 * 60 * 1000);
}

function timeOf(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export interface CacheWindowInput {
  view: Pick<RegionSyncView, "reason" | "lastSyncedAt" | "nextAllowedAt" | "message"> & {
    lastError?: string | null;
    startedAt?: string | null;
  };
  nowMs: number;
  ttlMs: number;
  /** 동시 실행 락 유지 시간(기본 3분) — 이보다 오래된 ‘수집 중’ 은 중단된 실행으로 본다 */
  lockMs?: number;
}

/** 시군구 캐시 상태 → 화면 문구·진행률 */
export function cacheWindowOf({ view, nowMs, ttlMs, lockMs = 3 * 60 * 1000 }: CacheWindowInput): CacheWindow {
  const safeTtl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : 24 * 60 * 60 * 1000;
  const next = timeOf(view.nextAllowedAt);
  const last = timeOf(view.lastSyncedAt);
  const errorText = (view.lastError ?? "").trim();

  if (view.reason === "running") {
    const started = timeOf(view.startedAt);
    // 락 시간을 넘긴 ‘수집 중’ 기록은 이전 실행이 중단된 것이다 — 다시 수집할 수 있게 보여 준다.
    if (started !== null && nowMs - started > lockMs) {
      return {
        state: "expired",
        label: "이전 실행 중단 · 수집 가능",
        remainingMs: 0,
        remainingText: "0분",
        progress: 1,
        runnable: true,
        note: `이전 실행이 끝나지 않은 것으로 보입니다(시작 ${formatDuration(
          nowMs - started,
        )} 전) — 다시 실행하면 이 시군구를 수집합니다.`,
      };
    }
    return {
      state: "running",
      label: CACHE_STATE_LABEL.running,
      remainingMs: 0,
      remainingText: "",
      progress: 0,
      runnable: false,
      note: "다른 실행이 이 시군구를 수집하고 있습니다 — 끝난 뒤 다시 확인하세요.",
    };
  }

  if (view.reason === "cooldown") {
    const remaining = next !== null ? next - nowMs : 0;
    return {
      state: "cooldown",
      label: CACHE_STATE_LABEL.cooldown,
      remainingMs: remaining,
      remainingText: remaining > 0 ? formatDuration(remaining) : "0분",
      progress: 0,
      runnable: remaining <= 0,
      note: `수집이 실패해 잠시 쉬는 중입니다 — ${
        remaining > 0 ? `${formatDuration(remaining)} 뒤` : "지금"
      } 다시 실행할 수 있습니다${errorText ? ` (원인: ${errorText})` : ""}.`,
    };
  }

  if (view.reason === "error") {
    return {
      state: "error",
      label: CACHE_STATE_LABEL.error,
      remainingMs: 0,
      remainingText: "",
      progress: 0,
      runnable: next === null || next <= nowMs,
      note: `수집 실패${errorText ? ` — 원인: ${errorText}` : ""}. 연동 상태(키·한도)를 확인한 뒤 다시 실행하세요.`,
    };
  }

  if (next === null && last === null) {
    return {
      state: "never",
      label: CACHE_STATE_LABEL.never,
      remainingMs: 0,
      remainingText: "",
      progress: 0,
      runnable: true,
      note: "아직 수집 이력이 없습니다 — 실행하면 이 시군구를 처음 수집합니다.",
    };
  }

  const remaining = next !== null ? next - nowMs : 0;
  const progress = Math.min(1, Math.max(0, 1 - remaining / safeTtl));

  if (next !== null && remaining > 0) {
    const expiring = remaining <= expiringThresholdMs(safeTtl);
    return {
      state: expiring ? "expiring" : "fresh",
      label: expiring ? CACHE_STATE_LABEL.expiring : CACHE_STATE_LABEL.fresh,
      remainingMs: remaining,
      remainingText: formatDuration(remaining),
      progress,
      runnable: false,
      note: expiring
        ? `캐시가 곧 만료됩니다 — ${formatDuration(remaining)} 뒤 새로 수집할 수 있습니다.`
        : `${formatDuration(remaining)} 동안은 기존 데이터로 응답합니다 (외부 API 호출 없음).`,
    };
  }

  return {
    state: "expired",
    label: CACHE_STATE_LABEL.expired,
    remainingMs: remaining,
    remainingText: "0분",
    progress: 1,
    runnable: true,
    note: "캐시가 만료되어 지금 새로 수집할 수 있습니다.",
  };
}

export interface CollectionOverview {
  total: number;
  /** 지금 수집 가능(캐시 만료·이력 없음) 시군구 수 */
  runnable: number;
  /** 캐시로 건너뛰는 시군구 수 */
  cached: number;
  /** 진행 중·재시도 대기로 막힌 시군구 수 */
  blocked: number;
  /** 실패 기록이 있는 시군구 수 */
  failed: number;
  /** 가장 이른 다음 수집 가능 시각 ISO */
  nextAt: string | null;
  /** 다음 수집까지 남은 시간 문구 (없으면 null) */
  nextText: string | null;
}

/** 여러 시군구의 캐시 상태를 한 줄로 요약한다 (대시보드 상단 안내용) */
export function collectionOverview(
  views: Array<
    Pick<RegionSyncView, "reason" | "lastSyncedAt" | "nextAllowedAt" | "message"> & {
      lastError?: string | null;
      startedAt?: string | null;
    }
  >,
  nowMs: number,
  ttlMs: number,
  lockMs?: number,
): CollectionOverview {
  let runnable = 0;
  let cached = 0;
  let blocked = 0;
  let failed = 0;
  let earliest: number | null = null;

  for (const view of views) {
    const window = cacheWindowOf({ view, nowMs, ttlMs, lockMs });
    if (window.runnable) runnable += 1;
    else if (window.state === "fresh" || window.state === "expiring") cached += 1;
    else blocked += 1;
    if (window.state === "cooldown" || window.state === "error") failed += 1;
    if (!window.runnable) {
      const next = timeOf(view.nextAllowedAt);
      if (next !== null && (earliest === null || next < earliest)) earliest = next;
    }
  }

  return {
    total: views.length,
    runnable,
    cached,
    blocked,
    failed,
    nextAt: earliest === null ? null : new Date(earliest).toISOString(),
    nextText: earliest === null ? null : formatDuration(Math.max(0, earliest - nowMs)),
  };
}
