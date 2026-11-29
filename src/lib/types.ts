/**
 * nongji-watch 도메인 타입
 *
 * 흐름: 건축인허가/건축물대장 수집 → 소규모 근린생활시설 필터 →
 *       필지(PNU) 기준 인접 농지 1:N 매칭 → 지도 POI 실영업 검증 → 스코어링 → UPSERT 저장
 */

/** 외부 데이터/검증 상태 플래그 */
export type DataStatus = "verified" | "mock" | "manual_needed" | "api_error";

/** 지도(POI) 검증 제공자 */
export type PoiProvider = "naver" | "kakao" | "google" | "mock";

/** 시군구 설정 단위 */
export interface Region {
  /** 시군구코드 5자리 (법정동코드 앞 5자리) */
  code: string;
  name: string;
  sido: string;
  /** 시군구 이하 법정동 조회에 쓰는 기본 법정동코드 접두(10자리 기준 앞 5자리) */
  sigunguCd: string;
  /** 참고 중심 좌표 (지도 미리보기용, 없을 수 있음) */
  center?: { lat: number; lng: number };
  active: boolean;
}

/** 건축인허가 / 건축물대장에서 정규화한 건축물 레코드 */
export interface BuildingRecord {
  /** 원천 관리번호 (건축인허가 관리번호 등) */
  sourceId: string;
  /** 19자리 PNU. 원천에 없으면 null (지번·법정동코드로 추정 생성 가능) */
  pnu: string | null;
  /** 법정동코드 10자리 */
  legalDongCode: string;
  sigunguCode: string;
  legalDongName: string;
  jibun: string;
  address: string;
  buildingName: string;
  /** 주용도명 (예: 제1종근린생활시설) */
  mainUseName: string;
  /** 세부용도명 (예: 소매점, 일반음식점) */
  detailUseName: string | null;
  /** 허가/신고 구분 */
  permitType: "허가" | "신고" | "기타";
  /** 인허가일 YYYY-MM-DD */
  permitDate: string;
  /** 대지면적 ㎡ */
  platAreaM2: number;
  /** 연면적 ㎡ */
  totalFloorAreaM2: number;
  /** 건축면적 ㎡ */
  buildingAreaM2: number;
  /** 지상 층수 */
  floorCount: number;
  /** 원천 상태 */
  sourceStatus: DataStatus;
  /** 좌표 (있으면 POI/필지 조회에 사용) */
  lat: number | null;
  lng: number | null;
}

/** 인접 농지 필지 (상가 1 : 농지 N) */
export interface FarmlandParcel {
  /** 19자리 PNU */
  pnu: string;
  legalDongCode: string;
  legalDongName: string;
  jibun: string;
  /** 지목: 전 / 답 / 과 */
  jimok: "전" | "답" | "과";
  /** 필지 면적 ㎡ */
  areaM2: number;
  /** 상가 필지 경계/중심에서의 거리 m */
  distanceM: number;
  /** 좌표 (있으면) */
  lat?: number | null;
  lng?: number | null;
  sourceStatus: DataStatus;
}

/** 제공자별 POI 조회 결과 */
export interface PoiProviderResult {
  provider: PoiProvider;
  status: DataStatus;
  /** 매칭된 장소명 (없으면 null) */
  matchedName: string | null;
  /** 업종/카테고리 */
  category: string | null;
  /** 도로명/지번 주소 */
  address: string | null;
  /** 상가 필지로부터 거리 m (제공자가 주지 않으면 계산값 또는 null) */
  distanceM: number | null;
  /** 이름 유사도 0~1 */
  nameSimilarity: number | null;
  /** 사람이 읽을 메시지 (실패 사유 등) */
  message: string | null;
  checkedAt: string;
}

/** 상가 단위 POI 종합 검증 결과 */
export interface PoiSummary {
  status: DataStatus;
  /** 실영업 장소로 매칭된 제공자 수 */
  matchedCount: number;
  /** 조회에 성공한 제공자 수 */
  respondedCount: number;
  /** 대표 장소명 */
  primaryName: string | null;
  /** 대표 업종 */
  primaryCategory: string | null;
  providers: PoiProviderResult[];
  checkedAt: string;
}

/** 스코어 산출 근거 한 줄 */
export interface ScoreFactor {
  key: "poi" | "density" | "farmlandCount" | "riceField";
  label: string;
  points: number;
  maxPoints: number;
  detail: string;
}

export interface ScoreResult {
  score: number;
  grade: "high" | "medium" | "low";
  factors: ScoreFactor[];
}

/** 우선순위 후보 (저장 단위) */
export interface Candidate {
  /** 저장 키: PNU 우선, 없으면 sigungu-원천ID */
  id: string;
  pnu: string | null;
  sigunguCode: string;
  sigunguName: string;
  legalDongCode: string;
  legalDongName: string;
  jibun: string;
  address: string;
  buildingName: string;
  mainUseName: string;
  detailUseName: string | null;
  permitType: "허가" | "신고" | "기타";
  permitDate: string;
  platAreaM2: number;
  totalFloorAreaM2: number;
  buildingAreaM2: number;
  floorCount: number;
  /** 대지면적 평 환산 */
  platAreaPyeong: number;
  /** 지도 검증 상태 */
  poi: PoiSummary;
  /** 인접 농지 1:N */
  farmlands: FarmlandParcel[];
  farmlandStats: {
    total: number;
    jeon: number;
    dap: number;
    gwa: number;
    areaM2: number;
    nearestM: number | null;
  };
  score: ScoreResult;
  /** 건축 데이터 원천 상태 */
  sourceStatus: DataStatus;
  /** 최초 수집 시각 */
  firstSeenAt: string;
  /** 마지막 갱신 시각 */
  lastSeenAt: string;
  /** 누적 수집 횟수 (UPSERT) */
  seenCount: number;
  /** 마지막 실행 ID */
  lastRunId: string;
}

/** 파이프라인 옵션 */
export interface PipelineOptions {
  /** 기준일 YYYY-MM-DD */
  baseDate: string;
  /** 조회 개월 수 (기본 18) */
  months: number;
  /** 대상 시군구 코드 */
  regionCodes: string[];
  /** 대지면적 하한 ㎡ (기본 99) */
  minPlatAreaM2: number;
  /** 대지면적 상한 ㎡ (기본 661) */
  maxPlatAreaM2: number;
  /** 인접 농지 반경 m (기본 30, 25~30) */
  radiusM: number;
  /** 목업 강제 여부 (키가 있어도 목업 사용) */
  forceMock: boolean;
}

export type StageKey = "collect" | "filter" | "spatial" | "poi" | "score" | "store";

export interface StageLog {
  stage: StageKey;
  status: "ok" | "partial" | "error" | "skipped";
  message: string;
  count: number | null;
  durationMs: number;
  at: string;
  details: string[];
}

export interface RunSummary {
  runId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  options: PipelineOptions;
  range: { from: string; to: string };
  dataMode: "live" | "mock" | "mixed";
  stages: StageLog[];
  counts: {
    collected: number;
    filtered: number;
    withFarmland: number;
    poiVerified: number;
    scored: number;
    inserted: number;
    updated: number;
  };
  warnings: string[];
  candidates: Candidate[];
}

export interface UpsertResult {
  inserted: number;
  updated: number;
  total: number;
}
