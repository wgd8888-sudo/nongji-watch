import type { Candidate, DataStatus, FarmlandParcel } from "../types";
import { farmlandStatsOf } from "../farmland";
import { scoreCandidate } from "../scoring";

/**
 * 저장된 후보를 읽기 시점에 정리한다.
 *
 * 목업 연속지적도 시절에 저장된 가짜 필지(sourceStatus === "mock")는 실제 지적도가 아니므로
 * 화면·API·리포트에 절대 노출하지 않는다. Firestore 문서 자체는 지우지 않고(안전),
 * 읽을 때 가짜 필지만 떼어내고 인접 농지 점수를 다시 계산한다.
 *
 * landStatus 필드가 없는 문서는 목업 시절 수집분이다. 연속지적도는 그때 연동되지 않았으므로
 * "unconfigured"로 표시해, 빈 목록이 "실제로 농지가 없다"는 뜻으로 오해되지 않게 한다.
 */
export function sanitizeCandidate(candidate: Candidate): Candidate {
  const farmlands: FarmlandParcel[] = Array.isArray(candidate.farmlands) ? candidate.farmlands : [];
  const realParcels = farmlands.filter((parcel) => parcel && parcel.sourceStatus !== "mock");
  const dropped = farmlands.length - realParcels.length;
  const legacy = candidate.landStatus === undefined;

  if (dropped === 0 && !legacy) return candidate;

  const landStatus: DataStatus = candidate.landStatus ?? (realParcels.length > 0 ? "verified" : "unconfigured");
  const effectiveParcels = landStatus === "unconfigured" ? [] : realParcels;
  // 가짜 필지가 붙어 있었거나 상태 필드가 없던 문서만 점수를 다시 계산한다(멱등).
  const farmlandStats = farmlandStatsOf(effectiveParcels);
  const score = scoreCandidate({
    poi: candidate.poi,
    platAreaM2: candidate.platAreaM2,
    totalFloorAreaM2: candidate.totalFloorAreaM2,
    buildingAreaM2: candidate.buildingAreaM2,
    farmlands: effectiveParcels,
    landStatus,
  });

  return {
    ...candidate,
    landStatus,
    farmlands: effectiveParcels,
    farmlandStats,
    score,
    ...(dropped > 0 ? { legacyMockParcels: dropped } : {}),
  };
}

export function sanitizeCandidates(candidates: Candidate[]): Candidate[] {
  return candidates.map(sanitizeCandidate);
}
