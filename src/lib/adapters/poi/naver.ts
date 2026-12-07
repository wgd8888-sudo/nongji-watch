import { fetchJson, RateLimiter } from "../../http";
import type { PoiQuery } from "../types";
import type { PoiProviderAdapter } from "./types";
import { buildSearchQuery, emptyResult } from "./types";
import { decidePoiMatch, pickMatchingAddress } from "./name-match";
import { haversineMeters } from "../../geo";

export type NaverMode = "hub" | "legacy";

interface NaverLocalItem {
  title: string;
  category: string;
  address: string;
  roadAddress: string;
  mapx: string;
  mapy: string;
}

interface NaverLocalResponse {
  items?: NaverLocalItem[];
}

const ENDPOINTS: Record<NaverMode, string> = {
  // NAVER API HUB (2026-07-31 기존 개발자센터 검색 API 신규 등록 중단 → 이관)
  hub: "https://naverapihub.apigw.ntruss.com/search/v1/local",
  legacy: "https://openapi.naver.com/v1/search/local.json",
};

export function buildNaverRequest(
  mode: NaverMode,
  clientId: string,
  clientSecret: string,
  params: URLSearchParams,
): { url: string; headers: Record<string, string> } {
  if (mode === "hub") {
    const hubParams = new URLSearchParams(params);
    hubParams.set("format", "json");
    return {
      url: `${ENDPOINTS.hub}?${hubParams.toString()}`,
      headers: {
        "X-NCP-APIGW-API-KEY-ID": clientId,
        "X-NCP-APIGW-API-KEY": clientSecret,
        Accept: "application/json",
      },
    };
  }
  return {
    url: `${ENDPOINTS.legacy}?${params.toString()}`,
    headers: {
      "X-Naver-Client-Id": clientId,
      "X-Naver-Client-Secret": clientSecret,
      Accept: "application/json",
    },
  };
}

/**
 * mapx/mapy 좌표 해석.
 * - NAVER API HUB: WGS84 경도/위도
 * - 기존 개발자센터 API: TM128(KATECH) 좌표계 → 위경도 변환 없이 거리 계산에서 제외
 */
export function parseNaverCoords(
  mode: NaverMode,
  mapx: string,
  mapy: string,
): { lat: number; lng: number } | null {
  const x = Number(mapx);
  const y = Number(mapy);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;

  if (mode === "hub") {
    if (x >= 124 && x <= 132 && y >= 33 && y <= 39) return { lat: y, lng: x };
    return null;
  }
  // TM128 좌표(수백만 단위)인 경우 위경도로 오인하지 않는다.
  return null;
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, "");
}

/**
 * 네이버 지역 검색 API 어댑터.
 * - NAVER API HUB: https://naverapihub.apigw.ntruss.com/search/v1/local
 *   헤더 X-NCP-APIGW-API-KEY-ID / X-NCP-APIGW-API-KEY
 * - 기존: https://openapi.naver.com/v1/search/local.json (2026-07-31 이후 신규 등록 중단)
 */
export class NaverPoiProvider implements PoiProviderAdapter {
  readonly provider = "naver" as const;
  readonly name = "네이버 지도";
  readonly live = true;
  readonly mode: NaverMode;
  private readonly limiter = new RateLimiter(60);

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    mode: NaverMode = "hub",
  ) {
    this.mode = mode;
  }

  async lookup(query: PoiQuery): Promise<ReturnType<typeof emptyResult>> {
    const checkedAt = new Date().toISOString();
    await this.limiter.wait();

    const params = new URLSearchParams({
      query: buildSearchQuery(query),
      display: "5",
      start: "1",
      sort: "random",
    });

    const { url, headers } = buildNaverRequest(this.mode, this.clientId, this.clientSecret, params);

    try {
      const data = await fetchJson<NaverLocalResponse>(url, { headers }, { timeoutMs: 7000, retries: 1 });

      const items = data.items ?? [];
      let best: { item: NaverLocalItem; point: { lat: number; lng: number } | null; distance: number | null; similarity: number; reason: string } | null = null;

      for (const item of items) {
        const name = stripTags(item.title);
        const point = parseNaverCoords(this.mode, item.mapx, item.mapy);
        const distance =
          query.lat !== null && query.lng !== null && point
            ? haversineMeters({ lat: query.lat, lng: query.lng }, point)
            : null;
        const decision = decidePoiMatch({
          queryName: query.buildingName || `${query.legalDongName} ${query.jibun}`,
          placeName: name,
          placeAddress: pickMatchingAddress(
            [item.address, item.roadAddress],
            query.legalDongName,
            query.jibun,
          ),
          distanceM: distance,
          legalDongName: query.legalDongName,
          jibun: query.jibun,
          queryHasName: Boolean(query.buildingName?.trim()),
        });
        if (decision.matched && (!best || decision.similarity > best.similarity)) {
          best = { item, point, distance, similarity: decision.similarity, reason: decision.reason };
        }
      }

      if (!best) {
        return {
          ...emptyResult("naver", "manual_needed", `검색 결과 ${items.length}건, 일치 장소 없음`, checkedAt),
        };
      }

      return {
        provider: "naver",
        status: "verified",
        matchedName: stripTags(best.item.title),
        category: best.item.category || null,
        address: best.item.roadAddress || best.item.address || null,
        distanceM: best.distance !== null ? Math.round(best.distance * 10) / 10 : null,
        nameSimilarity: Math.round(best.similarity * 100) / 100,
        // NAVER API HUB(WGS84)만 좌표로 쓸 수 있다 — 옛 개발자센터 TM128은 변환 없이 쓰지 않는다.
        lat: best.point?.lat ?? null,
        lng: best.point?.lng ?? null,
        message: `${best.reason} · ${this.mode === "hub" ? "NAVER API HUB" : "openapi.naver.com"}`,
        checkedAt,
      };
    } catch (error) {
      return {
        ...emptyResult(
          "naver",
          "api_error",
          error instanceof Error ? error.message : "네이버 지도 호출 실패",
          checkedAt,
        ),
      };
    }
  }
}
