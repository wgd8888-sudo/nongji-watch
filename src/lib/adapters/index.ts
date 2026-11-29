import { MockBuildingSource, MockParcelSource, MockPoiVerifier } from "../mock/sources";
import type { BuildingSource, ParcelSource, PoiVerifier } from "./types";
import { DataGoKrBuildingSource } from "./building-permit";
import { VWorldParcelSource } from "./land-vworld";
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
  forceMock?: boolean;
}

export interface AdapterBundle {
  buildings: BuildingSource;
  parcels: ParcelSource;
  poi: PoiVerifier;
  /** live/mock 어댑터 구성 요약 (로그·화면 표시용) */
  status: {
    buildings: { name: string; live: boolean; reason: string };
    parcels: { name: string; live: boolean; reason: string };
    poi: { name: string; live: boolean; reason: string; providers: string[] };
  };
}

/** 환경변수에서 어댑터 구성을 읽는다. 키가 하나도 없으면 전부 목업으로 동작한다. */
export function createAdapters(env: AdapterEnv): AdapterBundle {
  const forceMock = env.forceMock ?? false;

  const buildingLive = Boolean(env.dataGoKrKey) && !forceMock;
  const buildings: BuildingSource = buildingLive
    ? new DataGoKrBuildingSource(env.dataGoKrKey as string)
    : new MockBuildingSource();

  const parcelLive = Boolean(env.vworldKey) && !forceMock;
  const parcels: ParcelSource = parcelLive
    ? new VWorldParcelSource(env.vworldKey as string, env.vworldDomain ?? "localhost")
    : new MockParcelSource();

  const providers: PoiProviderAdapter[] = [];
  if (!forceMock) {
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

  const poi: PoiVerifier = providers.length > 0 ? new MapPoiVerifier(providers) : new MockPoiVerifier();

  return {
    buildings,
    parcels,
    poi,
    status: {
      buildings: {
        name: buildings.name,
        live: buildings.live,
        reason: buildings.live ? "건축HUB API 사용" : env.forceMock ? "목업 강제" : "DATA_GO_KR_API_KEY 미설정",
      },
      parcels: {
        name: parcels.name,
        live: parcels.live,
        reason: parcels.live ? "VWorld 연속지적도 사용" : env.forceMock ? "목업 강제" : "VWORLD_API_KEY 미설정",
      },
      poi: {
        name: poi.name,
        live: poi.live,
        reason:
          providers.length > 0
            ? "지도 제공자 API 사용"
            : env.forceMock
              ? "목업 강제"
              : "지도 API 키 미설정",
        providers: providers.map((p) => p.name),
      },
    },
  };
}
