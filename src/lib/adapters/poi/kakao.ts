import { fetchJson, RateLimiter } from "../../http";
import type { PoiQuery } from "../types";
import type { PoiProviderAdapter } from "./types";
import { buildSearchQuery, emptyResult } from "./types";
import { decidePoiMatch, pickMatchingAddress } from "./name-match";

interface KakaoDocument {
  place_name: string;
  category_name: string;
  category_group_code?: string;
  address_name: string;
  road_address_name: string;
  x: string;
  y: string;
  distance: string;
}

interface KakaoKeywordResponse {
  documents?: KakaoDocument[];
}

/**
 * 카카오 로컬 키워드 검색 어댑터.
 * https://dapi.kakao.com/v2/local/search/keyword.json — 좌표를 주면 distance(중심점 거리)를 함께 반환한다.
 */
export class KakaoPoiProvider implements PoiProviderAdapter {
  readonly provider = "kakao" as const;
  readonly name = "카카오맵";
  readonly live = true;
  private readonly limiter = new RateLimiter(60);

  constructor(private readonly restApiKey: string) {}

  async lookup(query: PoiQuery): Promise<ReturnType<typeof emptyResult>> {
    const checkedAt = new Date().toISOString();
    await this.limiter.wait();

    const params = new URLSearchParams({
      query: buildSearchQuery(query),
      size: "5",
    });
    if (query.lat !== null && query.lng !== null) {
      params.set("x", String(query.lng));
      params.set("y", String(query.lat));
      params.set("radius", "500");
      // 거리순 정렬은 좌표가 있을 때만 쓸 수 있다 (없으면 카카오가 결과를 주지 않는다)
      params.set("sort", "distance");
    } else {
      params.set("sort", "accuracy");
    }

    try {
      const data = await fetchJson<KakaoKeywordResponse>(
        `https://dapi.kakao.com/v2/local/search/keyword.json?${params.toString()}`,
        { headers: { Authorization: `KakaoAK ${this.restApiKey}` } },
        { timeoutMs: 7000, retries: 1 },
      );

      const documents = data.documents ?? [];
      let best: { doc: KakaoDocument; distance: number | null; similarity: number; reason: string } | null = null;

      for (const doc of documents) {
        const distance = doc.distance ? Number(doc.distance) : null;
        const decision = decidePoiMatch({
          queryName: query.buildingName || `${query.legalDongName} ${query.jibun}`,
          placeName: doc.place_name,
          placeAddress: pickMatchingAddress(
            [doc.address_name, doc.road_address_name],
            query.legalDongName,
            query.jibun,
          ),
          distanceM: distance,
          legalDongName: query.legalDongName,
          jibun: query.jibun,
          queryHasName: Boolean(query.buildingName?.trim()),
        });
        if (decision.matched && (!best || decision.similarity > best.similarity)) {
          best = { doc, distance, similarity: decision.similarity, reason: decision.reason };
        }
      }

      if (!best) {
        return emptyResult("kakao", "manual_needed", `검색 결과 ${documents.length}건, 일치 장소 없음`, checkedAt);
      }

      return {
        provider: "kakao",
        status: "verified",
        matchedName: best.doc.place_name,
        category: best.doc.category_name || null,
        categoryGroupCode: best.doc.category_group_code || null,
        address: best.doc.road_address_name || best.doc.address_name || null,
        distanceM: best.distance !== null ? Math.round(best.distance * 10) / 10 : null,
        nameSimilarity: Math.round(best.similarity * 100) / 100,
        message: best.reason,
        // 매칭된 장소의 좌표(x=경도, y=위도) — 후보 자체 좌표로 저장한다(무료 쿼터, 추가 호출 없음).
        lat: Number(best.doc.y) || null,
        lng: Number(best.doc.x) || null,
        checkedAt,
      };
    } catch (error) {
      return emptyResult(
        "kakao",
        "api_error",
        error instanceof Error ? error.message : "카카오맵 호출 실패",
        checkedAt,
      );
    }
  }
}
