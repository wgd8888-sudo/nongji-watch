import { NextResponse } from "next/server";
import { createStore, getRegionSyncInfo, getStoreInfo } from "@/lib/store";
import { getDataMode, getEnvStatus, getLandStatus, getParcelSourceInfo, getSourceStatus } from "@/lib/config/env";
import { REGIONS } from "@/lib/config/regions";
import {
  DEFAULT_MAX_PLAT_AREA_M2,
  DEFAULT_MIN_PLAT_AREA_M2,
  DEFAULT_MONTHS,
  DEFAULT_RADIUS_M,
  MAX_RADIUS_M,
  MIN_RADIUS_M,
} from "@/lib/constants";
import { regionSyncTtlHours, regionSyncTtlMs } from "@/lib/store/region-sync";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  let total = 0;
  try {
    total = (await createStore().list()).length;
  } catch {
    total = 0;
  }

  return NextResponse.json({
    dataMode: getDataMode(),
    landStatus: getLandStatus(),
    parcelSource: getParcelSourceInfo(),
    sources: getSourceStatus(),
    store: getStoreInfo(),
    regionSync: {
      ...getRegionSyncInfo(),
      ttlHours: regionSyncTtlHours(regionSyncTtlMs()),
    },
    env: getEnvStatus(),
    regions: REGIONS,
    defaults: {
      months: DEFAULT_MONTHS,
      radiusM: DEFAULT_RADIUS_M,
      minRadiusM: MIN_RADIUS_M,
      maxRadiusM: MAX_RADIUS_M,
      minPlatAreaM2: DEFAULT_MIN_PLAT_AREA_M2,
      maxPlatAreaM2: DEFAULT_MAX_PLAT_AREA_M2,
    },
    candidateCount: total,
  });
}
