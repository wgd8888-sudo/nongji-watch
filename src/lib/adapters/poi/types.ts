import type { PoiProvider, PoiProviderResult } from "../../types";
import type { PoiQuery } from "../types";

/** 지도 제공자별 어댑터 (단일 제공자 조회) */
export interface PoiProviderAdapter {
  readonly provider: PoiProvider;
  readonly name: string;
  readonly live: boolean;
  lookup(query: PoiQuery): Promise<PoiProviderResult>;
}

export function emptyResult(
  provider: PoiProvider,
  status: PoiProviderResult["status"],
  message: string | null,
  checkedAt: string,
): PoiProviderResult {
  return {
    provider,
    status,
    matchedName: null,
    category: null,
    address: null,
    distanceM: null,
    nameSimilarity: null,
    message,
    checkedAt,
  };
}

export function buildSearchQuery(query: PoiQuery): string {
  const name = query.buildingName?.trim();
  if (name && name.length >= 2) return name;
  return `${query.legalDongName} ${query.jibun}`.trim();
}
