import type { DataStatus, FarmlandParcel, Region } from "../types";
import type { DateRange } from "../date-range";
import type { CachedDong } from "../store/region-sync";

export interface AdapterLogger {
  (message: string): void;
}

export interface CollectContext {
  regions: Region[];
  range: DateRange;
  /** 테스트에서만 true (목업 어댑터 사용 표시) */
  allowMock?: boolean;
  log: AdapterLogger;
  /**
   * 시군구별 법정동코드 캐시. 시군구 실행 이력(Firestore)에 저장된 값을 넘기면
   * StanReginCd 를 다시 호출하지 않고, 어댑터가 새로 조회한 목록을 여기에 채워 저장할 수 있게 한다.
   */
  dongCache?: Record<string, { dongs: CachedDong[]; source: string; note?: string }>;
}

export interface BuildingCollectResult {
  records: import("../types").BuildingRecord[];
  status: DataStatus;
  message: string;
  /** 실제 호출에 성공한 오퍼레이션 수 */
  calls: number;
  /** 수집 단계 상세 로그 (지역·읍면동별 건수 등) */
  details?: string[];
}

export interface RegisterDetail {
  platAreaM2: number | null;
  totalFloorAreaM2: number | null;
  buildingAreaM2: number | null;
  mainUseName: string | null;
  detailUseName: string | null;
  status: DataStatus;
  message: string | null;
}

export interface BuildingSource {
  readonly name: string;
  readonly live: boolean;
  fetchPermits(context: CollectContext): Promise<BuildingCollectResult>;
  fetchRegisterDetail(
    record: import("../types").BuildingRecord,
    context: CollectContext,
  ): Promise<RegisterDetail>;
}

export interface NearbyQuery {
  pnu: string | null;
  address: string;
  jibun: string;
  legalDongCode: string;
  legalDongName: string;
  lat: number | null;
  lng: number | null;
  radiusM: number;
}

export interface ParcelSearchResult {
  parcels: FarmlandParcel[];
  status: DataStatus;
  message: string;
}

export interface ParcelSource {
  readonly name: string;
  readonly live: boolean;
  /** 인접 농지 소스 종류 — 화면·CSV에 "팜맵 판독"·"연속지적도" 출처 표기용 */
  readonly kind?: import("../types").LandSourceKind;
  /** 좌표가 없을 때 지번 주소로 좌표를 얻는다 */
  geocode(address: string): Promise<{ lat: number; lng: number } | null>;
  findNearby(query: NearbyQuery): Promise<ParcelSearchResult>;
}

export interface PoiQuery {
  pnu: string | null;
  buildingName: string;
  address: string;
  jibun: string;
  legalDongName: string;
  lat: number | null;
  lng: number | null;
}

export interface PoiVerifier {
  readonly name: string;
  readonly live: boolean;
  verify(query: PoiQuery): Promise<import("../types").PoiSummary>;
}
