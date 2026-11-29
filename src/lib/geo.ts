/**
 * 거리 계산 유틸 (소거리 근사: equirectangular)
 * 농지 인접 판정(수십 m 단위)에는 충분한 정밀도를 가진다.
 */

const EARTH_RADIUS_M = 6_371_008.8;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function roundMeters(distance: number): number {
  return Math.round(distance * 10) / 10;
}

type Position = [number, number]; // [lng, lat]

/** GeoJSON Polygon/MultiPolygon 면적(㎡) 근사 계산 (equirectangular 투영 후 shoelace) */
export function geometryAreaM2(geometry: unknown): number | null {
  if (!geometry || typeof geometry !== "object") return null;
  const g = geometry as { type?: string; coordinates?: unknown };
  const rings: Position[][] = [];

  if (g.type === "Polygon" && Array.isArray(g.coordinates)) {
    rings.push((g.coordinates as Position[][])[0] ?? []);
  } else if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
    for (const polygon of g.coordinates as Position[][][]) {
      if (Array.isArray(polygon?.[0])) rings.push(polygon[0]);
    }
  } else {
    return null;
  }

  let totalArea = 0;
  for (const ring of rings) {
    if (ring.length < 3) continue;
    const lat0 = ring.reduce((sum, [, lat]) => sum + lat, 0) / ring.length;
    const mPerDegLat = 111_132.95;
    const mPerDegLng = 111_320 * Math.cos(toRad(lat0));
    let area = 0;
    for (let i = 0; i < ring.length; i += 1) {
      const [lng1, lat1] = ring[i];
      const [lng2, lat2] = ring[(i + 1) % ring.length];
      const x1 = lng1 * mPerDegLng;
      const y1 = lat1 * mPerDegLat;
      const x2 = lng2 * mPerDegLng;
      const y2 = lat2 * mPerDegLat;
      area += x1 * y2 - x2 * y1;
    }
    totalArea += Math.abs(area / 2);
  }

  return totalArea > 0 ? Math.round(totalArea * 10) / 10 : null;
}

/** GeoJSON Polygon/MultiPolygon 좌표의 무게중심(정점 평균) */
export function geometryCentroid(geometry: unknown): { lat: number; lng: number } | null {
  if (!geometry || typeof geometry !== "object") return null;
  const g = geometry as { type?: string; coordinates?: unknown };
  const points: Position[] = [];
  const collect = (node: unknown): void => {
    if (!Array.isArray(node)) return;
    if (
      node.length >= 2 &&
      typeof node[0] === "number" &&
      typeof node[1] === "number"
    ) {
      points.push([node[0], node[1]]);
      return;
    }
    for (const child of node) collect(child);
  };
  collect(g.coordinates);
  if (points.length === 0) return null;
  const sum = points.reduce(
    (acc, [lng, lat]) => ({ lng: acc.lng + lng, lat: acc.lat + lat }),
    { lng: 0, lat: 0 },
  );
  return { lng: sum.lng / points.length, lat: sum.lat / points.length };
}
