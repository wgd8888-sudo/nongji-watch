import type { DataStatus, FarmlandParcel, Region } from "../types";
import type { DateRange } from "../date-range";

export interface AdapterLogger {
  (message: string): void;
}

export interface CollectContext {
  regions: Region[];
  range: DateRange;
  forceMock: boolean;
  log: AdapterLogger;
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
