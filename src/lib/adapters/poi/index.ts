import type { PoiSummary } from "../../types";
import type { PoiQuery, PoiVerifier } from "../types";
import type { PoiProviderAdapter } from "./types";
import { emptyResult } from "./types";

/**
 * 네이버·카카오·구글 등 여러 제공자의 조회 결과를 하나의 검증 상태로 합성한다.
 * - 하나라도 실영업 장소로 매칭되면 verified
 * - 호출은 성공했지만 매칭이 없으면 manual_needed (지도 미등록 → 현장/행정 확인 필요)
 * - 모든 제공자가 실패하면 api_error
 */
export class MapPoiVerifier implements PoiVerifier {
  readonly live = true;

  constructor(
    private readonly providers: PoiProviderAdapter[],
    readonly name = "지도 교차 검증",
  ) {}

  async verify(query: PoiQuery): Promise<PoiSummary> {
    const checkedAt = new Date().toISOString();

    const results = await Promise.all(
      this.providers.map(async (provider) => {
        try {
          return await provider.lookup(query);
        } catch (error) {
          return emptyResult(
            provider.provider,
            "api_error",
            error instanceof Error ? error.message : "제공자 호출 실패",
            checkedAt,
          );
        }
      }),
    );

    const verified = results.filter((r) => r.status === "verified");
    const responded = results.filter((r) => r.status === "verified" || r.status === "manual_needed");

    const status: PoiSummary["status"] =
      verified.length > 0 ? "verified" : responded.length > 0 ? "manual_needed" : "api_error";

    return {
      status,
      matchedCount: verified.length,
      respondedCount: responded.length,
      primaryName: verified[0]?.matchedName ?? null,
      primaryCategory: verified[0]?.category ?? null,
      primaryCategoryGroupCode: verified[0]?.categoryGroupCode ?? null,
      providers: results,
      checkedAt,
    };
  }
}
