import type {
  BuildingCollectResult,
  BuildingSource,
  CollectContext,
  NearbyQuery,
  ParcelSearchResult,
  ParcelSource,
  PoiQuery,
  PoiVerifier,
  RegisterDetail,
} from "./types";
import type { BuildingRecord, PoiSummary } from "../types";

/**
 * 외부 키가 없을 때 쓰는 "미연동" 어댑터.
 *
 * 예전에는 이 자리에서 목업 필지(전·답·과)를 만들어 넣었지만, 운영 화면에서 가짜 농지가
 * 실제 지적도처럼 보이는 문제가 있어 제거했다. 이제는 아무 데이터도 만들지 않고
 * 상태를 "unconfigured"(미연동)로 돌려주며, 화면은 그 사실을 그대로 표시한다.
 *
 * 목업은 단위 테스트에서만 쓴다(`mock/sources.ts`, createAdapters({ allowMock: true })).
 */

export class UnconfiguredBuildingSource implements BuildingSource {
  readonly name = "건축인허가 미연동";
  readonly live = false;

  async fetchPermits(_context: CollectContext): Promise<BuildingCollectResult> {
    return {
      records: [],
      status: "unconfigured",
      message: "DATA_GO_KR_API_KEY 미연동 — 건축인허가를 조회하지 않았습니다 (가짜 데이터 생성 없음)",
      calls: 0,
    };
  }

  async fetchRegisterDetail(_record: BuildingRecord, _context: CollectContext): Promise<RegisterDetail> {
    return {
      platAreaM2: null,
      totalFloorAreaM2: null,
      buildingAreaM2: null,
      mainUseName: null,
      detailUseName: null,
      status: "unconfigured",
      message: "DATA_GO_KR_API_KEY 미연동 — 건축물대장을 조회하지 않았습니다",
    };
  }
}

export class UnconfiguredParcelSource implements ParcelSource {
  readonly name = "연속지적도 미연동";
  readonly live = false;

  async geocode(_address: string): Promise<{ lat: number; lng: number } | null> {
    return null;
  }

  async findNearby(_query: NearbyQuery): Promise<ParcelSearchResult> {
    return {
      parcels: [],
      status: "unconfigured",
      message: "VWORLD_API_KEY 미연동 — 인접 농지를 조회하지 않았습니다 (가짜 필지 생성 없음)",
    };
  }
}

/** 지도 POI 키가 하나도 없을 때: 실영업 여부는 "수동 확인"으로 남긴다. */
export class UnconfiguredPoiVerifier implements PoiVerifier {
  readonly name = "지도 검증 미연동";
  readonly live = false;

  async verify(query: PoiQuery): Promise<PoiSummary> {
    return {
      status: "manual_needed",
      matchedCount: 0,
      respondedCount: 0,
      primaryName: null,
      primaryCategory: null,
      providers: [],
      checkedAt: new Date().toISOString(),
      message: "지도 API 키 미연동 — 실영업 여부를 확인하지 못했습니다(수동 확인)",
    };
  }
}
