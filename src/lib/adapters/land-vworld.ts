import { fetchJson, RateLimiter } from "../http";
import type { FarmlandParcel, DataStatus } from "../types";
import { normalizeJimok } from "../filter";
import { geometryAreaM2, geometryCentroid, haversineMeters, roundMeters } from "../geo";
import { parsePnu } from "../pnu";
import { normalizeJibun, parseKoreanAddress } from "../address";
import type { NearbyQuery, ParcelSearchResult, ParcelSource } from "./types";

interface VWorldFeature {
  properties?: Record<string, unknown>;
  geometry?: unknown;
}

interface VWorldDataResponse {
  response?: {
    status?: string;
    result?: {
      featureCollection?: { features?: VWorldFeature[] };
    };
    error?: { text?: string; code?: string };
  };
}

interface VWorldAddressResponse {
  response?: {
    status?: string;
    result?: { point?: { x?: string; y?: string } };
    error?: { text?: string };
  };
}

function asString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
}

/**
 * VWorld 연속지적도(LP_PA_CBND_BUBUN) 기반 인접 필지 조회 어댑터.
 * 좌표가 없으면 지번 주소로 지오코딩한 뒤 반경 내 필지를 가져온다.
 */
export class VWorldParcelSource implements ParcelSource {
  readonly name = "VWorld 연속지적도";
  readonly kind = "vworld" as const;
  readonly live = true;
  private readonly limiter = new RateLimiter(80);

  constructor(
    private readonly apiKey: string,
    private readonly domain = "localhost",
  ) {}

  async geocode(address: string): Promise<{ lat: number; lng: number } | null> {
    await this.limiter.wait();
    const params = new URLSearchParams({
      service: "address",
      request: "getCoord",
      version: "2.0",
      crs: "epsg:4326",
      address,
      refine: "true",
      simple: "false",
      format: "json",
      type: "parcel",
      key: this.apiKey,
    });

    try {
      const data = await fetchJson<VWorldAddressResponse>(
        `https://api.vworld.kr/req/address?${params.toString()}`,
        {},
        { timeoutMs: 7000, retries: 1 },
      );
      const point = data.response?.result?.point;
      if (!point?.x || !point?.y) return null;
      return { lat: Number(point.y), lng: Number(point.x) };
    } catch {
      return null;
    }
  }

  async findNearby(query: NearbyQuery): Promise<ParcelSearchResult> {
    let lat = query.lat;
    let lng = query.lng;

    if (lat === null || lng === null) {
      const point = await this.geocode(query.address);
      if (point) {
        lat = point.lat;
        lng = point.lng;
      }
    }

    if (lat === null || lng === null) {
      return {
        parcels: [],
        status: "manual_needed",
        message: "좌표·주소 지오코딩 실패 — 필지 반경 조회 불가",
      };
    }

    await this.limiter.wait();
    const params = new URLSearchParams({
      service: "data",
      request: "GetFeature",
      data: "LP_PA_CBND_BUBUN",
      key: this.apiKey,
      domain: this.domain,
      format: "json",
      size: "100",
      geometry: "true",
      attribute: "true",
      crs: "EPSG:4326",
      geomFilter: `POINT(${lng} ${lat})`,
      buffer: String(query.radiusM),
    });

    try {
      const data = await fetchJson<VWorldDataResponse>(
        `https://api.vworld.kr/req/data?${params.toString()}`,
        {},
        { timeoutMs: 10000, retries: 1 },
      );

      const status = data.response?.status;
      if (status && status !== "OK") {
        return {
          parcels: [],
          status: "api_error",
          message: data.response?.error?.text ?? `VWorld 응답 상태 ${status}`,
        };
      }

      const features = data.response?.result?.featureCollection?.features ?? [];
      const parcels: FarmlandParcel[] = [];

      for (const feature of features) {
        const props = feature.properties ?? {};
        const pnu = asString(props.pnu);
        if (!pnu || pnu.length !== 19) continue;

        const jimok = normalizeJimok(
          asString(props.jimok) ?? asString(props.jjimok) ?? asString(props.JIMOK),
        );
        if (!jimok) continue;

        const centroid = geometryCentroid(feature.geometry);
        const distance = centroid
          ? roundMeters(haversineMeters({ lat, lng }, centroid))
          : query.radiusM;

        const jibun =
          normalizeJibun(asString(props.jibun) ?? asString(props.JIBUN)) ??
          parsePnu(pnu)?.jibun ??
          "";

        const addr = asString(props.addr) ?? asString(props.ADDR) ?? asString(props.pnu_nm);
        const parsedAddress = addr ? parseKoreanAddress(addr) : { legalDongName: null, jibun: null };

        parcels.push({
          pnu,
          legalDongCode: parsePnu(pnu)?.legalDongCode ?? pnu.slice(0, 10),
          legalDongName: parsedAddress.legalDongName ?? query.legalDongName,
          jibun,
          jimok,
          areaM2: geometryAreaM2(feature.geometry) ?? 0,
          distanceM: distance,
          lat: centroid?.lat ?? null,
          lng: centroid?.lng ?? null,
          sourceStatus: "verified" as DataStatus,
        });
      }

      return {
        parcels,
        status: "verified",
        message: `반경 ${query.radiusM}m 내 필지 ${parcels.length}건`,
      };
    } catch (error) {
      return {
        parcels: [],
        status: "api_error",
        message: error instanceof Error ? error.message : "VWorld 필지 조회 실패",
      };
    }
  }
}
