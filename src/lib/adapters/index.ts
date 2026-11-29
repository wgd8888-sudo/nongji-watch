import { MockBuildingSource, MockParcelSource, MockPoiVerifier } from "../mock/sources";
import type { BuildingSource, ParcelSource, PoiVerifier } from "./types";
import { DataGoKrBuildingSource } from "./building-permit";
import { VWorldParcelSource } from "./land-vworld";
import { FarmmapParcelSource } from "./land-farmmap";
import type { LandSourceKind } from "../types";
import {
  UnconfiguredBuildingSource,
  UnconfiguredParcelSource,
  UnconfiguredPoiVerifier,
} from "./unconfigured";
import { NaverPoiProvider } from "./poi/naver";
import { KakaoPoiProvider } from "./poi/kakao";
import { GooglePoiProvider } from "./poi/google";
import { MapPoiVerifier } from "./poi";
import type { PoiProviderAdapter } from "./poi/types";

export interface AdapterEnv {
  dataGoKrKey?: string;
  vworldKey?: string;
  vworldDomain?: string;
  naverClientId?: string;
  naverClientSecret?: string;
  naverHubClientId?: string;
  naverHubClientSecret?: string;
  kakaoRestKey?: string;
  googleMapsKey?: string;
  /**
   * 목업 어댑터 허용 — 단위 테스트 전용.
   * 운영 API 경로에서는 절대 true 로 넘기지 않는다(요청 본문으로도 받지 않는다).
   */
  allowMock?: boolean;
}

export interface AdapterBundle {
  buildings: BuildingSource;
  parcels: ParcelSource;
  poi: PoiVerifier;
  /** 목업이 하나라도 섞였는지 (테스트 실행 표시용) */
  usingMock: boolean;
  /** live/미연동 어댑터 구성 요약 (로그·화면 표시용) */
  status: {
    buildings: { name: string; live: boolean; reason: string };
    parcels: { name: string; live: boolean; reason: string; kind: LandSourceKind | null; geocode: boolean };
    poi: { name: string; live: boolean; reason: string; providers: string[] };
  };
}

/**
 * 환경변수에서 어댑터 구성을 읽는다.
 * 키가 없으면 목업 대신 "미연동" 어댑터를 쓴다 — 가짜 데이터를 만들지 않는다.
 */
export function createAdapters(env: AdapterEnv): AdapterBundle {
  const allowMock = env.allowMock ?? false;

  const buildingLive = Boolean(env.dataGoKrKey) && !allowMock;
  const buildings: BuildingSource = buildingLive
    ? new DataGoKrBuildingSource(env.dataGoKrKey as string)
    : allowMock
      ? new MockBuildingSource()
      : new UnconfiguredBuildingSource();

  // 인접 농지 소스: VWORLD_API_KEY 가 있으면 브이월드(연속지적도)를 우선 쓰고,
  // 없으면 기존 DATA_GO_KR_API_KEY 하나로 호출되는 팜맵(농경지 전자지도)을 자동 사용한다.
  const farmmapLive = Boolean(env.dataGoKrKey) && !allowMock && !env.vworldKey;
  const parcelLive = Boolean(env.vworldKey) && !allowMock;
  const parcels: ParcelSource = parcelLive
    ? new VWorldParcelSource(env.vworldKey as string, env.vworldDomain ?? "localhost")
    : farmmapLive
      ? new FarmmapParcelSource(env.dataGoKrKey as string, { kakaoKey: env.kakaoRestKey })
      : allowMock
        ? new MockParcelSource()
        : new UnconfiguredParcelSource();

  const providers: PoiProviderAdapter[] = [];
  if (!allowMock) {
    // NAVER API HUB 키가 있으면 HUB를 우선 사용하고, 없으면 기존 개발자센터 API로 폴백한다.
    if (env.naverHubClientId && env.naverHubClientSecret) {
      providers.push(new NaverPoiProvider(env.naverHubClientId, env.naverHubClientSecret, "hub"));
    } else if (env.naverClientId && env.naverClientSecret) {
      providers.push(new NaverPoiProvider(env.naverClientId, env.naverClientSecret, "legacy"));
    }
    if (env.kakaoRestKey) {
      providers.push(new KakaoPoiProvider(env.kakaoRestKey));
    }
    if (env.googleMapsKey) {
      providers.push(new GooglePoiProvider(env.googleMapsKey));
    }
  }

  const poi: PoiVerifier =
    providers.length > 0
      ? new MapPoiVerifier(providers)
      : allowMock
        ? new MockPoiVerifier()
        : new UnconfiguredPoiVerifier();

  const usingMock = allowMock;

  return {
    buildings,
    parcels,
    poi,
    usingMock,
    status: {
      buildings: {
        name: buildings.name,
        live: buildings.live,
        reason: buildings.live
          ? "건축HUB API 사용"
          : allowMock
            ? "목업(테스트 전용)"
            : "DATA_GO_KR_API_KEY 미연동 — 수집하지 않음",
      },
      parcels: {
        name: parcels.name,
        live: parcels.live,
        kind: parcels.kind ?? null,
        geocode: Boolean(env.vworldKey || env.kakaoRestKey),
        reason: parcelLive
          ? "VWorld 연속지적도 사용"
          : farmmapLive
            ? env.kakaoRestKey
              ? "팜맵 판독(농경지 전자지도) 사용 — 지번 좌표는 카카오 주소검색"
              : "팜맵 판독 사용 — KAKAO_REST_API_KEY 미설정으로 지번 좌표를 얻지 못하면 제한"
            : allowMock
              ? "목업(테스트 전용)"
              : "인접 농지 소스 미연동 — DATA_GO_KR_API_KEY(팜맵)·VWORLD_API_KEY 가 없어 인접 농지 미조회(가짜 필지 없음)",
      },
      poi: {
        name: poi.name,
        live: poi.live,
        reason:
          providers.length > 0
            ? "지도 제공자 API 사용"
            : allowMock
              ? "목업(테스트 전용)"
              : "지도 API 키 미연동 — 수동 확인",
        providers: providers.map((p) => p.name),
      },
    },
  };
}
