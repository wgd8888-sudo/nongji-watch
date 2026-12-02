import type { Candidate, FarmlandParcel } from "./types";

/**
 * 현장 확인용 지도 링크 (카카오맵 위치 · 로드뷰)
 *
 * 후보에는 건물 좌표가 저장되지 않지만, 인접 농지 필지에는 팜맵 판독 좌표(lat·lng)가 있다.
 * - 후보 자체 좌표가 있으면 그 지점으로 지도·로드뷰를 연다.
 * - 없으면 주소(지번)로 카카오맵 검색을 연다.
 * - 로드뷰는 좌표가 있어야 바로 열 수 있으므로, 후보 좌표가 없을 때는 "경계에 맞닿은 가장 가까운 인접 필지"
 *   좌표를 쓴다. 실제 불법 주차·성토를 눈으로 확인하려는 지점과 사실상 같고, 어느 지점인지 화면에 표기한다.
 *
 * 링크 형식은 카카오맵 공식 링크 규격을 쓴다(키·결제 불필요):
 *   https://map.kakao.com/link/search/{검색어}
 *   https://map.kakao.com/link/map/{이름},{위도},{경도}
 *   https://map.kakao.com/link/roadview/{위도},{경도}
 */

const KAKAO_LINK_BASE = "https://map.kakao.com/link";

export interface MapPoint {
  lat: number;
  lng: number;
}

export interface MapTarget {
  /** 지도에 표시할 이름 (선택) */
  name?: string | null;
  /** 도로명·지번 주소 (있으면 검색어로 우선 사용) */
  address?: string | null;
  sigunguName?: string | null;
  legalDongName?: string | null;
  jibun?: string | null;
  lat?: number | null;
  lng?: number | null;
}

/** 좌표가 실제로 쓸 수 있는 값인지 (NaN·null·0,0 제외) */
export function validPoint(lat?: number | null, lng?: number | null): MapPoint | null {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return null;
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return null;
  if (Math.abs(la) < 1e-6 && Math.abs(ln) < 1e-6) return null;
  return { lat: la, lng: ln };
}

function roundCoord(value: number): string {
  return String(Math.round(value * 1e6) / 1e6);
}

/** 카카오맵 링크 이름에는 쉼표를 쓰지 않는다(이름,위도,경도 구분자와 충돌). */
function safeLabel(label: string | null | undefined): string {
  return (label ?? "").replace(/[,\n\r/]/g, " ").replace(/\s+/g, " ").trim();
}

/** 검색어: 주소가 있으면 주소, 없으면 시군구 + 법정동 + 지번 */
export function mapQueryOf(target: MapTarget): string {
  const address = (target.address ?? "").trim();
  if (address) return address;
  return [target.sigunguName, target.legalDongName, target.jibun]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ");
}

/** 카카오맵 검색 링크 (키 불필요) */
export function kakaoMapSearchUrl(query: string): string {
  return `${KAKAO_LINK_BASE}/search/${encodeURIComponent(query.trim())}`;
}

/** 카카오맵 특정 지점 링크 */
export function kakaoMapPointUrl(point: MapPoint, name?: string | null): string {
  const label = safeLabel(name);
  const prefix = label ? `${encodeURIComponent(label)},` : "";
  return `${KAKAO_LINK_BASE}/map/${prefix}${roundCoord(point.lat)},${roundCoord(point.lng)}`;
}

/** 카카오맵 로드뷰 링크 (좌표 필요) */
export function kakaoRoadviewUrl(point: MapPoint): string {
  return `${KAKAO_LINK_BASE}/roadview/${roundCoord(point.lat)},${roundCoord(point.lng)}`;
}

/** 후보 지도/로드뷰 링크 묶음 */
export interface MapLinks {
  /** 카카오맵 검색어 (주소 또는 지번) */
  query: string;
  /** 카카오맵 위치 보기 */
  mapUrl: string | null;
  /** 카카오맵 로드뷰 (좌표가 없으면 null) */
  roadviewUrl: string | null;
  /** 로드뷰를 연 지점 (없으면 null) */
  roadviewPoint: MapPoint | null;
  /** 로드뷰 지점이 후보 자체인지, 가장 가까운 인접 필지인지 */
  roadviewSource: "candidate" | "nearestFarmland" | null;
}

type CandidateCoords = Pick<Candidate, "farmlands"> & {
  address?: string | null;
  jibun?: string | null;
  sigunguName?: string | null;
  legalDongName?: string | null;
  lat?: number | null;
  lng?: number | null;
  buildingName?: string | null;
};

/** 좌표가 있는 필지 중 가장 가까운 필지 */
export function nearestParcelWithPoint(
  farmlands: FarmlandParcel[] | null | undefined,
): { parcel: FarmlandParcel; point: MapPoint } | null {
  if (!Array.isArray(farmlands)) return null;
  let best: { parcel: FarmlandParcel; point: MapPoint } | null = null;
  for (const parcel of farmlands) {
    const point = validPoint(parcel?.lat, parcel?.lng);
    if (!point) continue;
    if (!best || (parcel.distanceM ?? Number.POSITIVE_INFINITY) < (best.parcel.distanceM ?? Number.POSITIVE_INFINITY)) {
      best = { parcel, point };
    }
  }
  return best;
}

/** 후보의 카카오맵 위치·로드뷰 링크를 만든다. */
export function candidateMapLinks(
  candidate: CandidateCoords,
  options: { name?: string | null } = {},
): MapLinks {
  const query = mapQueryOf(candidate);
  const own = validPoint(candidate.lat, candidate.lng);
  const nearest = own ? null : nearestParcelWithPoint(candidate.farmlands);
  const point = own ?? nearest?.point ?? null;

  const mapUrl = own
    ? kakaoMapPointUrl(own, options.name ?? candidate.buildingName ?? null)
    : query
      ? kakaoMapSearchUrl(query)
      : null;

  return {
    query,
    mapUrl,
    roadviewUrl: point ? kakaoRoadviewUrl(point) : null,
    roadviewPoint: point,
    roadviewSource: own ? "candidate" : nearest ? "nearestFarmland" : null,
  };
}

/** 인접 필지의 지도·로드뷰 링크 */
export interface ParcelMapLinks {
  mapUrl: string | null;
  roadviewUrl: string | null;
}

export function parcelMapLinks(
  parcel: Pick<FarmlandParcel, "jibun" | "lat" | "lng"> & { legalDongName?: string | null },
  options: { sigunguName?: string | null } = {},
): ParcelMapLinks {
  const point = validPoint(parcel?.lat, parcel?.lng);
  if (point) {
    return {
      mapUrl: kakaoMapPointUrl(point, parcel.jibun),
      roadviewUrl: kakaoRoadviewUrl(point),
    };
  }
  const query = [options.sigunguName, parcel?.legalDongName, parcel?.jibun]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ");
  return {
    mapUrl: query ? kakaoMapSearchUrl(query) : null,
    roadviewUrl: null,
  };
}
