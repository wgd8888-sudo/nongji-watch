/**
 * 접속자 좌표 → 현재 시군구 + 인근 시군구 선별 (순수 함수).
 *
 * 현재 시군구 코드는 카카오 로컬 `coord2regioncode`로 판별한 값을 넘겨받고(정확),
 * 판별값이 없거나 표에 없을 때만 전국 시군구 중심 좌표 중 최근접으로 추정한다.
 * 인근 시군구 거리는 시군구 중심점 간 직선거리(근사)이며, 가까운 순으로 반환한다.
 */
import { SIGUNGU_CENTERS, findSigunguCenter, type SigunguCenter } from "./config/sigungu-coords";
import { haversineMeters } from "./geo";

export interface NearbyRegion extends SigunguCenter {
  /** 접속자 좌표 → 시군구 중심까지 직선거리(km, 소수 1자리) */
  distanceKm: number;
}

export interface NearbyOptions {
  /** 카카오 등으로 판별한 현재 시군구 코드 (없으면 최근접 중심으로 추정) */
  currentCode?: string | null;
  /** 인근으로 보여줄 최대 개수 (기본 4) */
  limit?: number;
  /** 인근으로 볼 최대 거리 km (기본 40) */
  radiusKm?: number;
}

export interface NearbyResult {
  current: NearbyRegion | null;
  nearby: NearbyRegion[];
  /** 현재 시군구를 코드로 확정하지 못하고 최근접 중심으로 추정했는지 */
  approximated: boolean;
  /** 반경(radiusKm) 안에 인근 시군구가 없어 반경을 넘겨 가까운 곳을 채웠는지 */
  extended: boolean;
}

/** 대한민국 본토·제주·울릉/독도 권역 (위·경도 범위) */
export const KOREA_BOUNDS = {
  minLat: 33.0,
  maxLat: 38.7,
  minLng: 124.3,
  maxLng: 132.1,
} as const;

export function isInKorea(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return (
    lat >= KOREA_BOUNDS.minLat &&
    lat <= KOREA_BOUNDS.maxLat &&
    lng >= KOREA_BOUNDS.minLng &&
    lng <= KOREA_BOUNDS.maxLng
  );
}

function roundKm(meters: number): number {
  return Math.round(meters / 100) / 10;
}

/**
 * 좌표 기준 현재 시군구와 인근 시군구를 고른다.
 * 범위를 벗어난 좌표(대한민국 밖)면 current·nearby 모두 비운다.
 */
export function findNearbyRegions(lat: number, lng: number, options: NearbyOptions = {}): NearbyResult {
  const limit = Math.max(1, options.limit ?? 4);
  const radiusKm = options.radiusKm && options.radiusKm > 0 ? options.radiusKm : 40;

  if (!isInKorea(lat, lng)) {
    return { current: null, nearby: [], approximated: false, extended: false };
  }

  const point = { lat, lng };
  const ranked: NearbyRegion[] = SIGUNGU_CENTERS.map((center) => ({
    ...center,
    distanceKm: roundKm(haversineMeters(point, { lat: center.lat, lng: center.lng })),
  })).sort((a, b) => a.distanceKm - b.distanceKm);

  const fromCode = options.currentCode ? findSigunguCenter(options.currentCode) : undefined;
  let current: NearbyRegion | null = null;
  let approximated = false;

  if (fromCode) {
    const distanceKm = roundKm(haversineMeters(point, { lat: fromCode.lat, lng: fromCode.lng }));
    current = { ...fromCode, distanceKm };
  } else {
    // 코드 없이 추정: 가장 가까운 중심이 60km 이내일 때만 현재 시군구로 인정한다.
    const nearest = ranked[0] ?? null;
    if (nearest && nearest.distanceKm <= 60) {
      current = nearest;
      approximated = true;
    }
  }

  const others = ranked.filter((entry) => entry.code !== current?.code);
  const withinRadius = others.filter((entry) => entry.distanceKm <= radiusKm);
  let nearby = withinRadius.slice(0, limit);
  let extended = false;
  if (nearby.length === 0) {
    nearby = others.slice(0, Math.min(limit, 3));
    extended = nearby.length > 0;
  }

  return { current, nearby, approximated, extended };
}
