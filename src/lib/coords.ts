import type { Candidate, CandidateCoordSource, PoiProvider, PoiSummary } from "./types";

/**
 * 후보 자체 좌표.
 *
 * 후보(건물)에는 원천 건축인허가 데이터에 좌표가 없어, 이미 호출 중인 무료 카카오 API 결과에서 얻는다.
 * - 장소 검색(POI)이 실영업으로 매칭되면 그 장소 좌표가 가장 정확하다 → coordSource "kakao", precision "place"
 * - 매칭이 없으면 지번 주소로 카카오 주소 검색(지오코딩)한 좌표를 쓴다 → coordSource "kakao", precision "address"
 * - 나중에 연속지적도 필지 기하에서 좌표를 얻으면 coordSource "parcel" 로 구분한다(현재 미사용).
 *
 * 좌표가 없으면 지도 링크는 주소 검색으로 열고, 로드뷰는 최근접 인접 필지 좌표를 대신 쓴다(lib/map-links.ts).
 */

export interface MapPoint {
  lat: number;
  lng: number;
}

export type CoordPrecision = "place" | "address";

export interface CandidateCoordinate extends MapPoint {
  coordSource: CandidateCoordSource;
  coordPrecision?: CoordPrecision;
}

/** 좌표가 실제로 쓸 수 있는 값인지 (NaN·null·0,0·범위 밖 제외) */
export function validPoint(lat?: number | null, lng?: number | null): MapPoint | null {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return null;
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return null;
  if (Math.abs(la) < 1e-6 && Math.abs(ln) < 1e-6) return null;
  return { lat: la, lng: ln };
}

/** 좌표 출처 표기 — 저장값 그대로(화면·리포트·민원 초안 공통) */
export const COORD_SOURCE_LABEL: Record<CandidateCoordSource, string> = {
  kakao: "카카오 지도·주소",
  parcel: "필지 좌표",
};

/** 좌표 출처를 사람이 읽는 문구로 — "카카오 장소 검색" / "카카오 주소 검색" / "필지 좌표" */
export function coordSourceText(
  source: CandidateCoordSource | null | undefined,
  precision?: CoordPrecision | null,
): string {
  if (source === "kakao") {
    if (precision === "place") return "카카오 장소 검색";
    if (precision === "address") return "카카오 주소 검색";
    return COORD_SOURCE_LABEL.kakao;
  }
  if (source === "parcel") return COORD_SOURCE_LABEL.parcel;
  return "출처 미기록";
}

/** 좌표를 "위도, 경도" 문자열로 (표시용, 6자리 반올림) */
export function coordPointText(point: MapPoint | null | undefined): string | null {
  if (!point) return null;
  const round = (value: number) => String(Math.round(value * 1e6) / 1e6);
  return `${round(point.lat)}, ${round(point.lng)}`;
}

/** POI 제공자 우선순위 — 실영업 매칭 장소 좌표는 카카오를 먼저 쓴다 */
const PROVIDER_ORDER: PoiProvider[] = ["kakao", "naver", "google"];

/**
 * POI 검증 결과에서 장소 좌표를 고른다.
 * - 실영업으로 매칭된(verified) 제공자만 쓴다 (매칭 없는 검색 결과의 좌표는 다른 지점일 수 있다).
 * - 카카오 → 네이버 → 구글 순.
 */
export function poiPointOf(poi?: PoiSummary | null): { point: MapPoint; provider: PoiProvider } | null {
  if (!poi || !Array.isArray(poi.providers)) return null;
  for (const provider of PROVIDER_ORDER) {
    for (const result of poi.providers) {
      if (result?.provider !== provider || result.status !== "verified") continue;
      const point = validPoint(result.lat, result.lng);
      if (point) return { point, provider };
    }
  }
  return null;
}

/** 후보 좌표 결정 — POI 장소 좌표(정확) → 건축 record 좌표(주소 지오코딩) */
export function candidateCoordinateOf(params: {
  poi?: PoiSummary | null;
  lat?: number | null;
  lng?: number | null;
}): CandidateCoordinate | null {
  const place = poiPointOf(params.poi);
  if (place) return { ...place.point, coordSource: "kakao", coordPrecision: "place" };
  const own = validPoint(params.lat, params.lng);
  if (own) return { ...own, coordSource: "kakao", coordPrecision: "address" };
  return null;
}

/** 저장된 후보 문서에서 좌표 읽기 (옛 문서는 없다) */
export function candidateCoordinate(
  candidate: Pick<Candidate, "lat" | "lng" | "coordSource" | "coordPrecision">,
): CandidateCoordinate | null {
  const point = validPoint(candidate.lat, candidate.lng);
  if (!point) return null;
  return {
    ...point,
    coordSource: candidate.coordSource ?? "kakao",
    coordPrecision: candidate.coordPrecision,
  };
}

/** 좌표가 저장돼 있는 후보인가 (좌표 보강 대상 판단) */
export function hasCandidateCoordinate(
  candidate: Pick<Candidate, "lat" | "lng"> & Partial<Pick<Candidate, "coordSource" | "coordPrecision">>,
): boolean {
  return validPoint(candidate.lat, candidate.lng) !== null;
}

/**
 * 병합할 때 기존 좌표를 유지해야 하는가.
 * - 새 결과에 좌표가 없으면(시간 예산·지오코딩 실패) 기존 좌표를 지우지 않는다.
 * - 새 결과가 주소 지오코딩 좌표인데 기존이 장소 좌표면 더 정확한 장소 좌표를 유지한다.
 */
export function shouldKeepExistingCoordinate(
  existing: Pick<Candidate, "lat" | "lng" | "coordSource" | "coordPrecision">,
  incoming: Pick<Candidate, "lat" | "lng" | "coordSource" | "coordPrecision">,
): boolean {
  const oldPoint = validPoint(existing.lat, existing.lng);
  if (!oldPoint) return false;
  const newPoint = validPoint(incoming.lat, incoming.lng);
  if (!newPoint) return true;
  return existing.coordPrecision === "place" && incoming.coordPrecision === "address";
}
