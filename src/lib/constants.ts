import type { DataStatus } from "./types";

/** 1평 = 3.305785㎡ (정확히 400/121) */
export const M2_PER_PYEONG = 400 / 121;

export const DEFAULT_MONTHS = 18;
export const MIN_MONTHS = 1;
export const MAX_MONTHS = 60;

/** 기본 30평 ~ 200평 */
export const DEFAULT_MIN_PLAT_AREA_M2 = Math.round(30 * M2_PER_PYEONG); // 99
export const DEFAULT_MAX_PLAT_AREA_M2 = Math.round(200 * M2_PER_PYEONG); // 661

/** 인허가 데이터에 상호가 없을 때 표시하는 자리표시자 */
export const NO_BUILDING_NAME = "(상호 없음)";

export const DEFAULT_RADIUS_M = 30;
export const MIN_RADIUS_M = 25;
export const MAX_RADIUS_M = 30;

/** 근린생활시설 판별 키워드 */
export const NEIGHBORHOOD_USE_KEYWORDS = ["근린생활시설"] as const;

/** 인접 농지로 볼 지목 */
export const FARMLAND_JIMOK = ["전", "답", "과"] as const;

export const DATA_STATUS_LABEL: Record<DataStatus, string> = {
  verified: "조회 완료",
  mock: "목업(테스트)",
  manual_needed: "수동 확인",
  api_error: "API 오류",
  unconfigured: "미연동",
  pending: "수집 대기",
};

export const GRADE_LABEL = {
  high: "우선 확인",
  medium: "검토 필요",
  low: "참고",
} as const;

export const STAGE_LABEL: Record<string, string> = {
  cache: "0. 시군구 24시간 캐시 확인",
  collect: "1. 수집 (건축인허가·건축물대장)",
  filter: "2. 소규모 근린생활시설 필터",
  spatial: "3. 인접 농지 공간 매칭 (PNU 1:N)",
  poi: "4. 실영업 교차 검증 (지도 POI)",
  score: "5. 우선순위 스코어링",
  store: "6. UPSERT 저장",
};

/** 인접 농지(필지) 출처 표기 */
export const LAND_SOURCE_LABEL = {
  farmmap: "출처: 팜맵 판독",
  vworld: "출처: 연속지적도",
} as const;

export const JIMOK_NAME: Record<string, "전" | "답" | "과" | null> = {
  "1": "전",
  "2": "답",
  "3": "과",
  전: "전",
  답: "답",
  과: "과",
  밭: "전",
  논: "답",
  과수원: "과",
};
