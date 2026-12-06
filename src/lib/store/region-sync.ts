import type { RegionSyncView } from "../types";

/**
 * 시군구별 24시간 수집 캐시 / 동시 실행 락.
 *
 * 전국 불특정 다수가 같은 시군구를 조회해도 외부 API(공공데이터포털·카카오·브이월드)를
 * 24시간에 한 번만 호출하도록 Firestore(운영) 또는 로컬 JSON(개발)에 실행 이력을 남긴다.
 *
 * 기록 필드(컬렉션 nongji_region_sync/{sigunguCd}):
 *   sigunguCd, regionName, status(running|completed|failed), lastSyncedAt, nextAllowedAt,
 *   startedAt, completedAt, candidateCount, lastRunId, lastError, updatedAt, dongs
 */

export type RegionSyncStatus = "running" | "completed" | "failed";

/** 법정동코드 캐시 (StanReginCd 재호출 절약) */
export interface CachedDong {
  code: string;
  name: string;
  parent?: string;
}

export interface RegionSyncRecord {
  sigunguCd: string;
  regionName: string;
  status: RegionSyncStatus;
  startedAt: string | null;
  completedAt: string | null;
  lastSyncedAt: string | null;
  nextAllowedAt: string | null;
  candidateCount: number;
  lastRunId: string | null;
  lastError: string | null;
  updatedAt: string;
  dongs?: CachedDong[];
  dongSource?: string;
  /**
   * 수집에 쓴 인접 농지 소스 지문(예: "farmmap:v1").
   * 소스가 바뀌면(미연동 → 팜맵 등) 24시간 캐시가 남아 있어도 그 시군구를 다시 수집한다.
   */
  sourceKey?: string | null;
}

/** acquired = 이번 실행에서 실제 수집, 나머지는 외부 API 호출 없이 건너뜀 */
export type RegionDecision = "acquired" | "cached" | "running" | "cooldown" | "error";

/**
 * 두 기록이 같은 상태인지 비교한다.
 * Firestore REST 는 문서 필드를 알파벳 순으로 돌려주므로 객체 전체 JSON 비교는 쓸 수 없다.
 * 동시성 판단에 필요한 필드만 본다.
 */
export function sameRegionSyncState(a: RegionSyncRecord | null, b: RegionSyncRecord | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.status === b.status &&
    a.lastRunId === b.lastRunId &&
    a.updatedAt === b.updatedAt &&
    a.startedAt === b.startedAt
  );
}

export interface RegionAcquireInput {
  sigunguCd: string;
  regionName: string;
  runId: string;
  now?: Date;
  /** 현재 실행의 인접 농지 소스 지문 — 저장된 값과 다르면 캐시를 무시하고 다시 수집한다. */
  sourceKey?: string | null;
}

export interface RegionAcquireResult {
  sigunguCd: string;
  regionName: string;
  decision: RegionDecision;
  state: RegionSyncRecord | null;
  lastSyncedAt: string | null;
  nextAllowedAt: string | null;
  candidateCount: number;
  message: string;
}

export interface RegionCompleteInput {
  sigunguCd: string;
  regionName: string;
  runId: string;
  now?: Date;
  candidateCount: number;
  dongs?: CachedDong[];
  dongSource?: string;
  sourceKey?: string | null;
}

export interface RegionFailInput {
  sigunguCd: string;
  regionName: string;
  runId: string;
  now?: Date;
  error: string;
}

export interface RegionSyncStore {
  readonly kind: "firestore" | "local" | "memory";
  readonly ttlMs: number;
  readonly lockMs: number;
  acquire(input: RegionAcquireInput): Promise<RegionAcquireResult>;
  complete(input: RegionCompleteInput): Promise<RegionSyncRecord>;
  fail(input: RegionFailInput): Promise<RegionSyncRecord>;
  get(sigunguCd: string): Promise<RegionSyncRecord | null>;
  list(): Promise<RegionSyncRecord[]>;
}

export const DEFAULT_REGION_SYNC_TTL_HOURS = 24;
export const DEFAULT_REGION_SYNC_LOCK_MINUTES = 3;
export const DEFAULT_FAILED_RETRY_MINUTES = 10;
/** 무료 한도 보호를 위해 짧게 잡을 수 있는 하한 (분) */
export const MIN_REGION_SYNC_TTL_MINUTES = 10;

function envNumber(key: string, fallback: number): number {
  const raw = Number(process.env[key]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

/** 캐시 유효 기간 (기본 24시간, REGION_SYNC_TTL_HOURS 로 조정) */
export function regionSyncTtlMs(): number {
  return Math.max(
    MIN_REGION_SYNC_TTL_MINUTES * 60 * 1000,
    envNumber("REGION_SYNC_TTL_HOURS", DEFAULT_REGION_SYNC_TTL_HOURS) * 60 * 60 * 1000,
  );
}

/** 동시 실행 락 유지 시간 (기본 3분, REGION_SYNC_LOCK_MINUTES) */
export function regionSyncLockMs(): number {
  return envNumber("REGION_SYNC_LOCK_MINUTES", DEFAULT_REGION_SYNC_LOCK_MINUTES) * 60 * 1000;
}

/** 수집 실패 후 재시도 대기 (기본 10분) */
export function failedRetryMs(): number {
  return envNumber("REGION_SYNC_FAILED_RETRY_MINUTES", DEFAULT_FAILED_RETRY_MINUTES) * 60 * 1000;
}

export function regionSyncTtlHours(ttlMs: number): number {
  return Math.round((ttlMs / (60 * 60 * 1000)) * 10) / 10;
}

function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * 저장된 기록과 현재 시각으로 실행 여부를 판단한다. (순수 함수)
 * - running + 3분 이내 → running (다른 실행이 진행 중)
 * - completed + 24시간 이내 → cached
 * - failed + 재시도 대기 중 → cooldown
 * - 그 외 → acquired
 */
export function decideRegion(
  record: RegionSyncRecord | null,
  now: Date,
  ttlMs: number,
  lockMs: number,
  sourceKey?: string | null,
): { decision: RegionDecision; message: string } {
  const nowMs = now.getTime();
  if (!record) return { decision: "acquired", message: "첫 수집 — 외부 API 조회" };

  if (record.status === "running") {
    const started = parseTime(record.startedAt) ?? parseTime(record.updatedAt);
    if (started !== null && nowMs - started < lockMs) {
      return { decision: "running", message: "다른 실행이 수집 중 — 이번에는 건너뜀" };
    }
    return { decision: "acquired", message: "이전 실행이 중단된 것으로 보고 다시 수집" };
  }

  if (record.status === "failed") {
    const retryAt = parseTime(record.nextAllowedAt);
    if (retryAt !== null && nowMs < retryAt) {
      return { decision: "cooldown", message: "최근 수집 실패 — 재시도 대기 중" };
    }
    return { decision: "acquired", message: "재시도 대기 시간 경과 — 다시 수집" };
  }

  // 수집 소스(인접 농지 어댑터)가 바뀌었으면 캐시가 남아 있어도 다시 수집한다.
  if (sourceKey !== undefined && sourceKey !== null) {
    const stored = record.sourceKey ?? null;
    if (stored !== sourceKey) {
      return {
        decision: "acquired",
        message: `수집 소스가 바뀌어 다시 수집 (${stored ?? "기존"} → ${sourceKey})`,
      };
    }
  }

  const last = parseTime(record.lastSyncedAt) ?? parseTime(record.completedAt);
  const next = parseTime(record.nextAllowedAt) ?? (last !== null ? last + ttlMs : null);
  if (next !== null && nowMs < next) {
    return { decision: "cached", message: "최근 24시간 내 수집 완료 — 기존 실데이터 사용" };
  }
  return { decision: "acquired", message: "캐시 만료 — 다시 수집" };
}

export function toRegionSyncView(
  result: Pick<RegionAcquireResult, "sigunguCd" | "regionName" | "decision" | "lastSyncedAt" | "nextAllowedAt" | "candidateCount" | "message"> & {
    lastError?: string | null;
    startedAt?: string | null;
  },
): RegionSyncView {
  const reason: RegionSyncView["reason"] =
    result.decision === "acquired"
      ? "executed"
      : result.decision === "cached"
        ? "cached"
        : result.decision === "running"
          ? "running"
          : result.decision === "cooldown"
            ? "cooldown"
            : "error";
  return {
    sigunguCd: result.sigunguCd,
    regionName: result.regionName,
    lastSyncedAt: result.lastSyncedAt,
    nextAllowedAt: result.nextAllowedAt,
    candidateCount: result.candidateCount,
    reason,
    message: result.message,
    ...(result.lastError ? { lastError: result.lastError } : {}),
    ...(result.startedAt ? { startedAt: result.startedAt } : {}),
  };
}

/** 여러 시군구 중 가장 이른 다음 수집 가능 시각 */
export function earliestNextSync(views: RegionSyncView[]): string | null {
  let earliest: number | null = null;
  for (const view of views) {
    const ms = parseTime(view.nextAllowedAt);
    if (ms === null) continue;
    if (earliest === null || ms < earliest) earliest = ms;
  }
  return earliest === null ? null : new Date(earliest).toISOString();
}

/**
 * acquire/complete/fail 의 공통 흐름.
 * 저장소별 putIfUnchanged 로 낙관적 동시성(비교 후 쓰기)을 구현한다.
 */
export abstract class BaseRegionSyncStore implements RegionSyncStore {
  abstract readonly kind: RegionSyncStore["kind"];

  constructor(
    readonly ttlMs: number = regionSyncTtlMs(),
    readonly lockMs: number = regionSyncLockMs(),
  ) {}

  protected abstract putIfUnchanged(
    sigunguCd: string,
    next: RegionSyncRecord,
    expected: RegionSyncRecord | null,
  ): Promise<boolean>;

  /** 사전조건 없이 덮어쓴다 (자기 실행의 완료/실패 기록용). */
  protected abstract put(sigunguCd: string, next: RegionSyncRecord): Promise<void>;

  abstract get(sigunguCd: string): Promise<RegionSyncRecord | null>;
  abstract list(): Promise<RegionSyncRecord[]>;

  /**
   * complete/fail 기록을 확실히 남긴다.
   * 비교 후 쓰기가 (필드 순서 등 사소한 차이로) 거절되면, 이 실행이 아직 소유자일 때만 덮어쓴다.
   */
  private async saveOwned(record: RegionSyncRecord, runId: string): Promise<void> {
    const current = await this.get(record.sigunguCd);
    // 다른 실행이 이미 상태를 바꿨으면 그 기록을 덮어쓰지 않는다.
    if (current && current.lastRunId !== runId) return;

    const written = await this.putIfUnchanged(record.sigunguCd, record, current);
    if (written) return;
    const latest = await this.get(record.sigunguCd);
    if (!latest || latest.lastRunId === runId) {
      await this.put(record.sigunguCd, record);
    }
  }

  async acquire(input: RegionAcquireInput): Promise<RegionAcquireResult> {
    const now = input.now ?? new Date();
    const nowISO = now.toISOString();
    const existing = await this.get(input.sigunguCd);
    const verdict = decideRegion(existing, now, this.ttlMs, this.lockMs, input.sourceKey);

    if (verdict.decision !== "acquired") {
      return {
        sigunguCd: input.sigunguCd,
        regionName: input.regionName,
        decision: verdict.decision,
        state: existing,
        lastSyncedAt: existing?.lastSyncedAt ?? null,
        nextAllowedAt: existing?.nextAllowedAt ?? null,
        candidateCount: existing?.candidateCount ?? 0,
        message: verdict.message,
      };
    }

    const running: RegionSyncRecord = {
      sigunguCd: input.sigunguCd,
      regionName: input.regionName,
      status: "running",
      startedAt: nowISO,
      completedAt: existing?.completedAt ?? null,
      lastSyncedAt: existing?.lastSyncedAt ?? null,
      nextAllowedAt: existing?.nextAllowedAt ?? null,
      candidateCount: existing?.candidateCount ?? 0,
      lastRunId: input.runId,
      lastError: null,
      updatedAt: nowISO,
      dongs: existing?.dongs,
      dongSource: existing?.dongSource,
      sourceKey: input.sourceKey ?? existing?.sourceKey ?? null,
    };

    const acquired = await this.putIfUnchanged(input.sigunguCd, running, existing);
    if (acquired) {
      return {
        sigunguCd: input.sigunguCd,
        regionName: input.regionName,
        decision: "acquired",
        state: running,
        lastSyncedAt: running.lastSyncedAt,
        nextAllowedAt: running.nextAllowedAt,
        candidateCount: running.candidateCount,
        message: verdict.message,
      };
    }

    // 다른 요청이 먼저 락을 잡았다 → 실제 상태를 다시 읽어 그에 맞게 건너뛴다.
    const latest = await this.get(input.sigunguCd);
    const again = decideRegion(latest, now, this.ttlMs, this.lockMs, input.sourceKey);
    return {
      sigunguCd: input.sigunguCd,
      regionName: input.regionName,
      decision: again.decision === "acquired" ? "running" : again.decision,
      state: latest,
      lastSyncedAt: latest?.lastSyncedAt ?? null,
      nextAllowedAt: latest?.nextAllowedAt ?? null,
      candidateCount: latest?.candidateCount ?? 0,
      message: "다른 요청이 먼저 수집을 시작 — 이번에는 건너뜀",
    };
  }

  async complete(input: RegionCompleteInput): Promise<RegionSyncRecord> {
    const now = input.now ?? new Date();
    const nowISO = now.toISOString();
    const current = await this.get(input.sigunguCd);
    const record: RegionSyncRecord = {
      sigunguCd: input.sigunguCd,
      regionName: input.regionName,
      status: "completed",
      startedAt: current?.startedAt ?? nowISO,
      completedAt: nowISO,
      lastSyncedAt: nowISO,
      nextAllowedAt: new Date(now.getTime() + this.ttlMs).toISOString(),
      candidateCount: input.candidateCount,
      lastRunId: input.runId,
      lastError: null,
      updatedAt: nowISO,
      dongs: input.dongs ?? current?.dongs,
      dongSource: input.dongSource ?? current?.dongSource,
      sourceKey: input.sourceKey ?? current?.sourceKey ?? null,
    };
    await this.saveOwned(record, input.runId);
    return record;
  }

  async fail(input: RegionFailInput): Promise<RegionSyncRecord> {
    const now = input.now ?? new Date();
    const nowISO = now.toISOString();
    const current = await this.get(input.sigunguCd);
    const record: RegionSyncRecord = {
      sigunguCd: input.sigunguCd,
      regionName: input.regionName,
      status: "failed",
      startedAt: current?.startedAt ?? nowISO,
      completedAt: current?.completedAt ?? null,
      // 실패해도 이전 성공 수집 시각은 유지해 캐시 판단이 왜곡되지 않게 한다.
      lastSyncedAt: current?.lastSyncedAt ?? null,
      nextAllowedAt: new Date(now.getTime() + failedRetryMs()).toISOString(),
      candidateCount: current?.candidateCount ?? 0,
      lastRunId: input.runId,
      lastError: input.error.slice(0, 300),
      updatedAt: nowISO,
      dongs: current?.dongs,
      dongSource: current?.dongSource,
    };
    await this.saveOwned(record, input.runId);
    return record;
  }
}
