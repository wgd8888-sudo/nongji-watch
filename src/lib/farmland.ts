import type { FarmlandParcel } from "./types";
import { normalizeJimok } from "./filter";

export interface FarmlandStats {
  total: number;
  jeon: number;
  dap: number;
  gwa: number;
  areaM2: number;
  nearestM: number | null;
}

/** 인접 필지 목록 → 지목별 개수·면적·최근접 거리 요약 */
export function farmlandStatsOf(parcels: FarmlandParcel[]): FarmlandStats {
  let jeon = 0;
  let dap = 0;
  let gwa = 0;
  let area = 0;
  let nearest: number | null = null;
  for (const parcel of parcels) {
    const jimok = normalizeJimok(parcel.jimok as string);
    if (jimok === "전") jeon += 1;
    else if (jimok === "답") dap += 1;
    else if (jimok === "과") gwa += 1;
    area += Number(parcel.areaM2) || 0;
    if (nearest === null || parcel.distanceM < nearest) nearest = parcel.distanceM;
  }
  return {
    total: parcels.length,
    jeon,
    dap,
    gwa,
    areaM2: Math.round(area * 10) / 10,
    nearestM: nearest !== null ? Math.round(nearest * 10) / 10 : null,
  };
}
