import type { Candidate, DataStatus, FarmlandParcel, UpsertResult } from "../types";
import { compareCandidatePriority } from "../priority";
import { farmlandStatsOf } from "../farmland";
import { scoreCandidate } from "../scoring";
import { shouldKeepExistingCoordinate } from "../coords";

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

/**
 * 기존에 채워 둔 인접 농지(팜맵·연속지적도) 데이터를 이번 갱신 결과로 덮어쓰지 않아야 하는가.
 *
 * 재수집은 후보를 새로 만들기 때문에, 인접 농지를 이번 실행에서 조회하지 못했으면
 * (시간 예산 초과 → pending, 일시 실패 → api_error, 좌표 확보 실패 → manual_needed) 필지가 빈 배열로 온다.
 * 이때 그대로 덮어쓰면 이미 채운 필지와 점수가 0점으로 초기화되므로, 기존 verified 데이터가 있으면 보존한다.
 * - 이번 결과가 verified 면 새로 조회한 값이므로 그대로 쓴다.
 * - 소스가 바뀌면(연속지적도 ↔ 팜맵) 의미가 다른 데이터이므로 보존하지 않는다.
 */
function shouldPreserveFarmland(existing: Candidate, incoming: Candidate): boolean {
  if (existing.landStatus !== "verified") return false;
  if (!Array.isArray(existing.farmlands)) return false;
  if (incoming.landStatus === "verified" || incoming.landStatus === "mock") return false;
  if (incoming.landSource && existing.landSource && incoming.landSource !== existing.landSource) return false;
  return true;
}

/**
 * 기존 문서와 새 수집 결과를 합친다. firstSeenAt 보존 + 누적 횟수 증가.
 * 이미 채운 인접 농지는 유지하고, POI·면적처럼 새로 확인된 값이 있으면 그 값으로 점수만 다시 계산한다.
 */
export function mergeCandidate(
  existing: Candidate,
  incoming: Candidate,
  incrementSeen = true,
): Candidate {
  const merged: Candidate = {
    ...incoming,
    firstSeenAt: existing.firstSeenAt || incoming.firstSeenAt,
    seenCount: incrementSeen ? (existing.seenCount ?? 0) + 1 : (existing.seenCount ?? 1),
    lastSeenAt: incoming.lastSeenAt,
  };
  // 저장해 둔 후보 자체 좌표를 잃지 않는다(이번 실행에서 좌표를 못 얻었거나 주소 좌표로 내려갈 때).
  if (shouldKeepExistingCoordinate(existing, incoming)) {
    merged.lat = existing.lat;
    merged.lng = existing.lng;
    merged.coordSource = existing.coordSource;
    merged.coordPrecision = existing.coordPrecision;
  }
  if (!shouldPreserveFarmland(existing, incoming)) return merged;

  const farmlands: FarmlandParcel[] = existing.farmlands;
  // 보존한 필지는 실제로 조회된 값이므로 상태도 verified 로 되돌린다(빈 배열로 0점 처리되지 않게).
  const landStatus: DataStatus = "verified";
  return {
    ...merged,
    farmlands,
    farmlandStats: farmlandStatsOf(farmlands),
    landSource: existing.landSource,
    landStatus,
    score: scoreCandidate({
      poi: incoming.poi ?? existing.poi,
      platAreaM2: incoming.platAreaM2,
      totalFloorAreaM2: incoming.totalFloorAreaM2,
      buildingAreaM2: incoming.buildingAreaM2 || existing.buildingAreaM2,
      farmlands,
      landStatus,
    }),
  };
}

export function sortCandidates(candidates: Candidate[]): Candidate[] {
  // 기본 정렬: 실영업 검증 + 차량유입 높은 업종 → 검증 일반 업종 → 수동 확인 (lib/priority.ts)
  return [...candidates].sort(compareCandidatePriority);
}
