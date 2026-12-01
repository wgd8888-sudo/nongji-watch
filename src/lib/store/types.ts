import type { Candidate, UpsertResult } from "../types";
import { compareCandidatePriority } from "../priority";

export interface UpsertOptions {
  /** false 면 누적 수집 횟수(seenCount)를 늘리지 않는다 — 인접 농지만 보강하는 갱신에 사용 */
  incrementSeen?: boolean;
}

export interface CandidateStore {
  readonly kind: "firestore" | "local";
  readonly name: string;
  /** 중복 방지 UPSERT (동일 id → 갱신, 최초 수집 시각 보존) */
  upsert(candidates: Candidate[], options?: UpsertOptions): Promise<UpsertResult>;
  list(): Promise<Candidate[]>;
  get(id: string): Promise<Candidate | null>;
  clear(): Promise<number>;
}

/** 기존 문서와 새 수집 결과를 합친다. firstSeenAt 보존 + 누적 횟수 증가. */
export function mergeCandidate(
  existing: Candidate,
  incoming: Candidate,
  incrementSeen = true,
): Candidate {
  return {
    ...incoming,
    firstSeenAt: existing.firstSeenAt || incoming.firstSeenAt,
    seenCount: incrementSeen ? (existing.seenCount ?? 0) + 1 : (existing.seenCount ?? 1),
    lastSeenAt: incoming.lastSeenAt,
  };
}

export function sortCandidates(candidates: Candidate[]): Candidate[] {
  // 기본 정렬: 실영업 검증 + 차량유입 높은 업종 → 검증 일반 업종 → 수동 확인 (lib/priority.ts)
  return [...candidates].sort(compareCandidatePriority);
}
