import { fetchJson, RateLimiter } from "../../http";
import type { PoiQuery } from "../types";
import type { PoiProviderAdapter } from "./types";
import { buildSearchQuery, emptyResult } from "./types";
import { decidePoiMatch } from "./name-match";
import { haversineMeters } from "../../geo";

interface GooglePlace {
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  primaryTypeDisplayName?: { text?: string };
  types?: string[];
}

interface GoogleSearchResponse {
  places?: GooglePlace[];
}

/**
 * Google Places API (New) Text Search 어댑터.
 * https://places.googleapis.com/v1/places:searchText
 * 과금이 발생할 수 있어 locationBias 로 반경을 좁혀 호출한다.
 */
export class GooglePoiProvider implements PoiProviderAdapter {
  readonly provider = "google" as const;
  readonly name = "구글 지도";
  readonly live = true;
  private readonly limiter = new RateLimiter(80);

  constructor(private readonly apiKey: string) {}

  async lookup(query: PoiQuery): Promise<ReturnType<typeof emptyResult>> {
    const checkedAt = new Date().toISOString();
    await this.limiter.wait();

    const body: Record<string, unknown> = {
      textQuery: `${buildSearchQuery(query)} ${query.legalDongName ?? ""}`.trim(),
      languageCode: "ko",
      maxResultCount: 5,
    };
    if (query.lat !== null && query.lng !== null) {
      body.locationBias = {
        circle: {
          center: { latitude: query.lat, longitude: query.lng },
          radius: 300,
        },
      };
    }

    try {
      const data = await fetchJson<GoogleSearchResponse>(
        "https://places.googleapis.com/v1/places:searchText",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": this.apiKey,
            "X-Goog-FieldMask":
              "places.displayName,places.formattedAddress,places.location,places.primaryTypeDisplayName,places.types",
          },
          body: JSON.stringify(body),
        },
        { timeoutMs: 8000, retries: 1 },
      );

      const places = data.places ?? [];
      let best: { place: GooglePlace; point: { lat: number; lng: number } | null; distance: number | null; similarity: number; reason: string } | null = null;

      for (const place of places) {
        const name = place.displayName?.text ?? "";
        const point =
          place.location?.latitude !== undefined && place.location?.longitude !== undefined
            ? { lat: place.location.latitude, lng: place.location.longitude }
            : null;
        const distance =
          query.lat !== null && query.lng !== null && place.location?.latitude !== undefined && place.location?.longitude !== undefined
            ? haversineMeters(
                { lat: query.lat, lng: query.lng },
                { lat: place.location.latitude, lng: place.location.longitude },
              )
            : null;
        const decision = decidePoiMatch({
          queryName: query.buildingName || `${query.legalDongName} ${query.jibun}`,
          placeName: name,
          placeAddress: place.formattedAddress ?? null,
          distanceM: distance,
          legalDongName: query.legalDongName,
          jibun: query.jibun,
          queryHasName: Boolean(query.buildingName?.trim()),
        });
        if (decision.matched && (!best || decision.similarity > best.similarity)) {
          best = { place, point, distance, similarity: decision.similarity, reason: decision.reason };
        }
      }

      if (!best) {
        return emptyResult("google", "manual_needed", `검색 결과 ${places.length}건, 일치 장소 없음`, checkedAt);
      }

      return {
        provider: "google",
        status: "verified",
        matchedName: best.place.displayName?.text ?? null,
        category: best.place.primaryTypeDisplayName?.text ?? best.place.types?.[0] ?? null,
        address: best.place.formattedAddress ?? null,
        distanceM: best.distance !== null ? Math.round(best.distance * 10) / 10 : null,
        nameSimilarity: Math.round(best.similarity * 100) / 100,
        lat: best.point?.lat ?? null,
        lng: best.point?.lng ?? null,
        message: best.reason,
        checkedAt,
      };
    } catch (error) {
      return emptyResult(
        "google",
        "api_error",
        error instanceof Error ? error.message : "구글 지도 호출 실패",
        checkedAt,
      );
    }
  }
}
