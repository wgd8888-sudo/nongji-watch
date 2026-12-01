/**
 * 인접 농지 자동 이어 채우기 규칙.
 *
 * 팜맵은 응답이 1콜당 약 1초라 파이프라인 한 번(함수 60초)에서 모든 후보의 인접 필지를 채울 수 없다.
 * 파이프라인은 시간 안에서 채우고 나머지를 '수집 대기(pending)'로 남기므로, 이어서 채우는 호출을
 * 묶어 주는 규칙을 여기에 모아 둔다(화면과 테스트가 같은 규칙을 본다).
 *
 * 원칙
 * - 페이지를 열기만 해서는 절대 자동 실행하지 않는다(접속자가 늘면 API 부하가 그대로 늘어난다).
 * - 파이프라인을 **직접 실행**해 새로 수집한 시군구가 있고(executedRegionCount > 0),
 *   수집 대기 건이 남아 있을 때만 자동으로 이어서 채운다.
 * - 캐시로 건너뛴 실행은 새 후보가 없으므로 자동 호출하지 않는다.
 */
export interface AutoEnrichInput {
  /** 이번 파이프라인 실행에서 실제로 외부 API를 호출해 수집한 시군구 수 */
  executedRegionCount: number;
  /** 아직 인접 농지를 채우지 못한 후보 수 (모르면 null) */
  pendingFarmland: number | null | undefined;
}

/** 자동 이어 채우기 라운드 상한 — 라운드마다 서버리스 함수 1회(최대 60초)를 쓴다. */
export const AUTO_ENRICH_MAX_ROUNDS = 12;
/** 사용자가 직접 누른 '인접 농지 채우기'의 라운드 상한 */
export const MANUAL_ENRICH_MAX_ROUNDS = 20;

export function shouldAutoEnrich(input: AutoEnrichInput): boolean {
  if (input.executedRegionCount <= 0) return false;
  return (input.pendingFarmland ?? 0) > 0;
}

/** 이번 라운드 뒤에 같은 요청을 한 번 더 보낼 가치가 있는가 (무한 반복 방지) */
export function shouldContinueEnrich(params: {
  /** 이번 라운드가 남긴 수집 대기 건수 */
  remaining: number | null | undefined;
  /** 이번 라운드에서 실제로 채운 건수 */
  processed: number | null | undefined;
  /** 서버 저장소 기준 남은 건수 (조회 실패 시 null) */
  pendingAfter: number | null | undefined;
  round: number;
  maxRounds: number;
  stopped: boolean;
}): boolean {
  if (params.stopped) return false;
  if (params.round >= params.maxRounds) return false;
  if (!params.remaining || params.remaining <= 0) return false;
  // 시간 예산 안에 아무 것도 못 채웠으면 같은 요청을 반복해도 결과가 같다.
  if (!params.processed) return false;
  if (params.pendingAfter !== null && params.pendingAfter !== undefined && params.pendingAfter <= 0) return false;
  return true;
}
