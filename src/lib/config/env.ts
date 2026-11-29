import type { DataMode, LandSourceKind } from "../types";

export interface EnvItem {
  key: string;
  label: string;
  group: "수집" | "지도" | "저장";
  configured: boolean;
  required: boolean;
  note: string;
}

/** 키 값 자체는 절대 노출하지 않고 설정 여부만 돌려준다. */
export function getEnvStatus(): EnvItem[] {
  const has = (key: string): boolean => Boolean(process.env[key]?.trim());

  return [
    {
      key: "DATA_GO_KR_API_KEY",
      label: "공공데이터포털 인증키",
      group: "수집",
      configured: has("DATA_GO_KR_API_KEY"),
      required: true,
      note: "건축HUB 건축인허가정보·건축물대장 조회 (data.go.kr 활용신청)",
    },
    {
      key: "VWORLD_API_KEY",
      label: "VWorld API 키",
      group: "수집",
      configured: has("VWORLD_API_KEY"),
      required: false,
      note: "브이월드 연속지적도 필지 조회 (있으면 팜맵보다 우선. 없으면 DATA_GO_KR_API_KEY로 팜맵 판독 사용)",
    },
    {
      key: "VWORLD_DOMAIN",
      label: "VWorld 등록 도메인",
      group: "수집",
      configured: has("VWORLD_DOMAIN"),
      required: false,
      note: "VWorld 콘솔에 등록한 도메인 (미설정 시 localhost)",
    },
    {
      key: "NAVER_API_HUB_CLIENT_ID",
      label: "NAVER API HUB Client ID",
      group: "지도",
      configured: has("NAVER_API_HUB_CLIENT_ID"),
      required: false,
      note: "NAVER API HUB 지역 검색 — 2026-07-31 이후 신규 발급 경로 (권장)",
    },
    {
      key: "NAVER_API_HUB_CLIENT_SECRET",
      label: "NAVER API HUB Client Secret",
      group: "지도",
      configured: has("NAVER_API_HUB_CLIENT_SECRET"),
      required: false,
      note: "NAVER API HUB 지역 검색 시크릿",
    },
    {
      key: "NAVER_CLIENT_ID",
      label: "네이버 개발자센터 Client ID",
      group: "지도",
      configured: has("NAVER_CLIENT_ID"),
      required: false,
      note: "기존 openapi.naver.com 지역 검색 (신규 등록 중단, 기존 키만 동작)",
    },
    {
      key: "NAVER_CLIENT_SECRET",
      label: "네이버 개발자센터 Client Secret",
      group: "지도",
      configured: has("NAVER_CLIENT_SECRET"),
      required: false,
      note: "기존 지역 검색 API 시크릿",
    },
    {
      key: "KAKAO_REST_API_KEY",
      label: "카카오 REST API 키",
      group: "지도",
      configured: has("KAKAO_REST_API_KEY"),
      required: false,
      note: "카카오 로컬 키워드 검색 — 일 300,000회 무료",
    },
    {
      key: "GOOGLE_MAPS_API_KEY",
      label: "구글 Places API 키",
      group: "지도",
      configured: has("GOOGLE_MAPS_API_KEY"),
      required: false,
      note: "Places API (New) — 호출당 과금, 보조 검증용",
    },
    {
      key: "FIREBASE_PROJECT_ID",
      label: "Firebase 프로젝트 ID",
      group: "저장",
      configured: has("FIREBASE_PROJECT_ID"),
      required: false,
      note: "Firestore 저장 + 시군구 24시간 캐시 (Spark 무료 플랜). 미설정 시 로컬 JSON",
    },
    {
      key: "FIREBASE_API_KEY",
      label: "Firebase 웹 API 키",
      group: "저장",
      configured: has("FIREBASE_API_KEY"),
      required: false,
      note: "Firestore REST 접근용 (보안 규칙 필요)",
    },
    {
      key: "FIREBASE_COLLECTION",
      label: "Firestore 컬렉션",
      group: "저장",
      configured: has("FIREBASE_COLLECTION"),
      required: false,
      note: "기본값 nongji_candidates / 캐시 nongji_region_sync",
    },
  ];
}

export interface SourceStatus {
  buildings: boolean;
  parcels: boolean;
  poi: boolean;
}

/** 어떤 실데이터 출처가 연동되어 있는지 (값은 노출하지 않음) */
export function getSourceStatus(): SourceStatus {
  const has = (key: string): boolean => Boolean(process.env[key]?.trim());
  return {
    buildings: has("DATA_GO_KR_API_KEY"),
    // 브이월드 우선, 없으면 팜맵(DATA_GO_KR_API_KEY)
    parcels: has("VWORLD_API_KEY") || has("DATA_GO_KR_API_KEY"),
    poi: Boolean(
      (has("NAVER_API_HUB_CLIENT_ID") && has("NAVER_API_HUB_CLIENT_SECRET")) ||
        (has("NAVER_CLIENT_ID") && has("NAVER_CLIENT_SECRET")) ||
        has("KAKAO_REST_API_KEY") ||
        has("GOOGLE_MAPS_API_KEY"),
    ),
  };
}

/** 인접 농지(필지) 소스 정보 — 화면·CSV의 “출처: 팜맵 판독” 표기에 쓴다. */
export interface ParcelSourceInfo {
  kind: LandSourceKind | null;
  name: string;
  /** 팜맵은 지적공부상 '지목'이 아니라 경작 판독이다 */
  label: string;
  live: boolean;
  geocode: boolean;
}

export function getParcelSourceInfo(): ParcelSourceInfo {
  const has = (key: string): boolean => Boolean(process.env[key]?.trim());
  if (has("VWORLD_API_KEY")) {
    return {
      kind: "vworld",
      name: "VWorld 연속지적도",
      label: "출처: 연속지적도",
      live: true,
      geocode: true,
    };
  }
  if (has("DATA_GO_KR_API_KEY")) {
    return {
      kind: "farmmap",
      name: "팜맵 판독(농경지 전자지도)",
      label: "출처: 팜맵 판독",
      live: true,
      geocode: has("KAKAO_REST_API_KEY"),
    };
  }
  return { kind: null, name: "미연동", label: "인접 농지 미조회", live: false, geocode: false };
}

/**
 * 데이터 모드 요약.
 * 운영 경로에서는 목업을 만들지 않으므로 "mock"은 테스트 실행에서만 나타난다.
 * - live: 세 출처 모두 연동
 * - mixed: 일부만 연동 (미연동 항목은 화면에 미조회로 표시)
 * - unconfigured: 실데이터 출처가 하나도 없음 (가짜 데이터 없음)
 */
export function getDataMode(): DataMode {
  const { buildings, parcels, poi } = getSourceStatus();
  if (buildings && parcels && poi) return "live";
  if (!buildings && !parcels && !poi) return "unconfigured";
  return "mixed";
}

/** 인접 농지(연속지적도) 상태 */
export function getLandStatus(): "live" | "unconfigured" {
  return getSourceStatus().parcels ? "live" : "unconfigured";
}
