/**
 * nongji-watch 도메인 타입
 *
 * 흐름: 건축인허가/건축물대장 수집 → 소규모 근린생활시설 필터 →
 *       필지(PNU) 기준 인접 농지 1:N 매칭 → 지도 POI 실영업 검증 → 스코어링 → UPSERT 저장
 */

/**
 * 외부 데이터/검증 상태 플래그
 * - unconfigured: 외부 키 미연동으로 조회하지 않음 (가짜 데이터를 만들지 않은 상태)
 * - pending: 소스는 연동되어 있지만 이번 실행의 시간 예산을 넘겨 아직 조회하지 않음 (인접 농지 채우기로 이어서 수집)
 * - mock: 단위 테스트에서만 쓰는 목업 (운영 경로에서는 생성되지 않는다)
 */
export type DataStatus = "verified" | "mock" | "manual_needed" | "api_error" | "unconfigured" | "pending";

/**
 * 데이터 모드 요약
 * - live: 건축인허가·연속지적도·지도 POI 모두 실데이터
 * - mixed: 일부만 연동 (미연동 항목은 비워 두고 화면에 표시)
 * - unconfigured: 실데이터 출처가 하나도 연동되지 않음
 * - mock: 테스트용 목업 실행
 */
export type DataMode = "live" | "mixed" | "unconfigured" | "mock";

/** 지도(POI) 검증 제공자 */
export type PoiProvider = "naver" | "kakao" | "google" | "mock";

/**
 * 후보 자체 좌표의 출처
 * - kakao: 이미 호출 중인 무료 카카오 API 결과 (장소 검색 매칭 또는 지번 주소 검색)
 * - parcel: 연속지적도/팜맵 필지 기하에서 얻은 좌표 (현재 미사용, 확장 대비)
 */
export type CandidateCoordSource = "kakao" | "parcel";

/** 인접 농지(필지) 소스 종류 */
export type LandSourceKind = "vworld" | "farmmap";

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
  /** 카카오 카테고리 그룹 코드 (CE7 카페, FD6 음식점 …) — 제공자가 주지 않거나 옛 문서면 없음 */
  categoryGroupCode?: string | null;
  /** 도로명/지번 주소 */
  address: string | null;
  /** 상가 필지로부터 거리 m (제공자가 주지 않으면 계산값 또는 null) */
  distanceM: number | null;
  /** 이름 유사도 0~1 */
  nameSimilarity: number | null;
  /** 사람이 읽을 메시지 (실패 사유 등) */
  message: string | null;
  /** 매칭된 장소의 좌표 (제공자가 주지 않거나 옛 문서면 없음) */
  lat?: number | null;
  lng?: number | null;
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
  /** 대표 업종의 카카오 그룹 코드 (없으면 상호·업종 문구로 차량 유입을 판정) */
  primaryCategoryGroupCode?: string | null;
  providers: PoiProviderResult[];
  checkedAt: string;
  /** 종합 메시지 (미연동·일부 실패 등) */
  message?: string | null;
}

/** 스코어 산출 근거 한 줄 */
export interface ScoreFactor {
  /** site = 대지 여유(건폐율·주차 수용) — 산식 v2에서 추가. 옛 문서에는 이 항목이 없다. */
  key: "poi" | "density" | "site" | "farmlandCount" | "riceField";
  label: string;
  points: number;
  maxPoints: number;
  detail: string;
}

export interface ScoreResult {
  score: number;
  grade: "high" | "medium" | "low";
  factors: ScoreFactor[];
  /** 점수 산식 버전 (2 이상이면 대지 여유 항목 포함). 옛 저장 문서에는 없다(v1). */
  version?: number;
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
  /**
   * 후보 자체 좌표 (카카오 장소 검색 매칭 또는 지번 주소 지오코딩).
   * 옛 문서에는 없다 — 없으면 지도는 주소 검색, 로드뷰는 최근접 인접 필지 좌표를 쓴다.
   */
  lat?: number | null;
  lng?: number | null;
  /** 후보 좌표 출처 */
  coordSource?: CandidateCoordSource;
  /** 좌표 정밀도 — place(장소 검색 매칭) / address(지번 주소 지오코딩) */
  coordPrecision?: "place" | "address";
  /** 인접 농지 1:N */
  farmlands: FarmlandParcel[];
  /** 인접 농지 출처 — farmmap(팜맵 판독) · vworld(연속지적도). 없으면 옛 문서 */
  landSource?: LandSourceKind;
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
  /**
   * 인접 농지(연속지적도) 조회 상태.
   * VWORLD_API_KEY 미연동이면 "unconfigured" 이며 farmlands 는 빈 배열이다(가짜 필지 없음).
   * 필드가 없는 문서는 목업 시절 수집분이므로 조회 시점에 정리된다.
   */
  landStatus?: DataStatus;
  /** 목업 시절 저장된 가짜 필지를 읽기 시점에 제거한 건수 (DB 문서는 보존) */
  legacyMockParcels?: number;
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
}

export type StageKey = "cache" | "collect" | "filter" | "spatial" | "poi" | "score" | "store";

export interface StageLog {
  stage: StageKey;
  status: "ok" | "partial" | "error" | "skipped";
  message: string;
  count: number | null;
  durationMs: number;
  at: string;
  details: string[];
}

export interface RegionSyncView {
  sigunguCd: string;
  regionName: string;
  lastSyncedAt: string | null;
  nextAllowedAt: string | null;
  candidateCount: number;
  /** 이번 실행에서 API 호출을 건너뛴 이유 (cached · running · cooldown · error) */
  reason: "cached" | "running" | "cooldown" | "error" | "executed";
  message: string;
  /** 마지막 수집 실패 원인 (있으면 화면에서 복구 안내에 쓴다) */
  lastError?: string | null;
  /** 이번(또는 마지막) 실행의 시작 시각 — 수집 중 표시가 오래됐는지 판단에 쓴다 */
  startedAt?: string | null;
}

export interface RunSummary {
  runId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  options: PipelineOptions;
  range: { from: string; to: string };
  dataMode: DataMode;
  /** 인접 농지(연속지적도) 조회 상태 — unconfigured 이면 미조회(가짜 필지 없음) */
  landStatus: DataStatus;
  /** 이번 실행에서 24시간 캐시로 건너뛴 시군구 (기존 실데이터 표시) */
  cachedRegions: RegionSyncView[];
  /** 이번 실행에서 실제로 수집한 시군구 */
  executedRegions: RegionSyncView[];
  /** 동시 실행 락·실패 쿨다운으로 건너뛴 시군구 */
  skippedRegions: RegionSyncView[];
  /** 캐시된 시군구를 포함해 다음에 새로 수집할 수 있는 가장 이른 시각 */
  nextSyncAt: string | null;
  regionSync: {
    ttlHours: number;
    lockMinutes: number;
    store: "firestore" | "local" | "memory";
  };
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
