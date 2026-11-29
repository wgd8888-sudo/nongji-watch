import { fetchText, RateLimiter } from "../http";
import { parseXmlItems, parseXmlValue } from "../xml";
import type { DataStatus, FarmlandParcel } from "../types";
import { normalizeJimok } from "../filter";
import { normalizePnu } from "../pnu";
import type { NearbyQuery, ParcelSearchResult, ParcelSource } from "./types";

/**
 * 팜맵(농림수산식품교육문화정보원 「팜 맵 조회 서비스」, data.go.kr 15057368) 기반 인접 필지 어댑터.
 *
 * 흐름: 카카오 주소검색(지번→WGS84) → EPSG:5179 변환 → 반경 조회(getAreaBasedFarmmapInfo)
 *       → 판독(논·밭·과수·시설) 정규화 → 필요한 필지만 상세 조회(getIdBasedFarmmapInfo)로 경계·면적·거리 계산
 *
 * 주의
 * - 팜맵은 지적공부상 '지목'이 아니라 2020~2022년 항공영상 기준 '경작 판독'이다. 화면·CSV에는 "출처: 팜맵 판독"으로 표기한다.
 * - 반경 조회 응답에는 경계 좌표가 없다(상세 오퍼레이션만 제공). 응답이 1콜당 ~1초 걸리므로 상세 호출 수를 제한한다.
 * - 결과 없음(resultCode 3 NODATA_ERROR)·필수값 누락·키 오류는 type=json 이어도 XML(또는 JSON 오류 봉투)로 온다.
 */

const BASE = "https://apis.data.go.kr/B552895/getFarmmapService";
const KAKAO_ADDRESS_URL = "https://dapi.kakao.com/v2/local/search/address.json";

/** 판독코드 → 지목(전·답·과). 04(시설)은 농지가 아니므로 제외한다. */
export const FARMMAP_INTERPRET_JIMOK: Record<string, "전" | "답" | "과" | null> = {
  "01": "답", // 논
  "02": "전", // 밭
  "03": "과", // 과수
  "04": null, // 시설
};

export interface FarmmapItem {
  fmapInnb?: string;
  vdptYr?: string;
  pnuLnmCd?: string;
  lglEmdCd?: string;
  lglEmdNm?: string;
  lnm?: string;
  intprCd?: string;
  intprNm?: string;
  /** MultiPolygon(GeoJSON), EPSG:5179 — 상세 오퍼레이션에서만 온다 */
  fmapBdcrd?: unknown;
}

export interface FarmmapPayload {
  resultCode: string | null;
  resultMsg: string | null;
  items: FarmmapItem[];
  totalCount: number | null;
  /** 응답 형식 (json·xml) — 분기 파싱 흔적 */
  format: "json" | "xml" | "unknown";
  /** 사람이 읽을 수 있는 오류 문구 (없으면 null) */
  error: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function itemsOf(raw: unknown): FarmmapItem[] {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const items: FarmmapItem[] = [];
  for (const entry of list) {
    const record = asRecord(entry);
    if (record) items.push(record as FarmmapItem);
  }
  return items;
}

/**
 * 팜맵 응답 파서 — JSON/XML 분기.
 * - 정상: { response: { header, body: { items: { item }, totalCount } } }
 * - 결과 없음: XML <resultCode>3</resultCode> (NODATA_ERROR)
 * - 키 오류: JSON { OpenAPI_ServiceResponse: { cmmMsgHeader: { returnReasonCode: "30" } } } (HTTP 403)
 */
export function parseFarmmapPayload(text: string): FarmmapPayload {
  const body = (text ?? "").trim();
  if (body.length === 0) {
    return { resultCode: null, resultMsg: null, items: [], totalCount: null, format: "unknown", error: "빈 응답" };
  }

  if (body.startsWith("{")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      return { resultCode: null, resultMsg: null, items: [], totalCount: null, format: "unknown", error: "JSON 파싱 실패" };
    }
    const root = asRecord(parsed) ?? {};

    // data.go.kr 공통 오류 봉투 (키 오류·트래픽 초과 등)
    const serviceError = asRecord(root.OpenAPI_ServiceResponse);
    if (serviceError) {
      const header = asRecord(serviceError.cmmMsgHeader) ?? {};
      const code = header.returnReasonCode ? String(header.returnReasonCode) : null;
      const message = [header.errMsg, header.returnAuthMsg].filter(Boolean).join(" · ") || "공공데이터포털 오류";
      return {
        resultCode: code,
        resultMsg: message,
        items: [],
        totalCount: null,
        format: "json",
        error: `팜맵 호출 거부(${code ?? "?"}) — ${message}`,
      };
    }

    const response = asRecord(root.response) ?? {};
    const header = asRecord(response.header) ?? {};
    const resultCode = header.resultCode ? String(header.resultCode) : null;
    const resultMsg = header.resultMsg ? String(header.resultMsg) : null;
    const responseBody = asRecord(response.body) ?? {};
    const itemsContainer = responseBody.items;
    const items = itemsOf(asRecord(itemsContainer)?.item ?? itemsContainer);
    const totalCount =
      responseBody.totalCount !== undefined && responseBody.totalCount !== null
        ? Number(responseBody.totalCount)
        : null;

    const ok = resultCode === null || resultCode === "0" || resultCode === "00";
    const noData = resultCode === "3" || resultCode === "03";
    return {
      resultCode,
      resultMsg,
      items,
      totalCount: Number.isFinite(totalCount as number) ? (totalCount as number) : null,
      format: "json",
      error: ok || noData ? null : `팜맵 응답 오류(${resultCode}) — ${resultMsg ?? ""}`.trim(),
    };
  }

  if (body.startsWith("<")) {
    const resultCode = parseXmlValue(body, "resultCode");
    const resultMsg = parseXmlValue(body, "resultMsg");
    const items = parseXmlItems(body).map((row) => {
      const item: FarmmapItem = { ...row };
      if (row.fmapBdcrd) {
        try {
          item.fmapBdcrd = JSON.parse(row.fmapBdcrd);
        } catch {
          item.fmapBdcrd = undefined;
        }
      }
      return item;
    });
    const ok = resultCode === null || resultCode === "0" || resultCode === "00";
    const noData = resultCode === "3" || resultCode === "03";
    return {
      resultCode,
      resultMsg,
      items,
      totalCount: null,
      format: "xml",
      error: ok || noData ? null : `팜맵 응답 오류(${resultCode ?? "?"}) — ${resultMsg ?? ""}`.trim(),
    };
  }

  return {
    resultCode: null,
    resultMsg: null,
    items: [],
    totalCount: null,
    format: "unknown",
    error: `알 수 없는 응답 형식: ${body.slice(0, 80)}`,
  };
}

/** 판독코드·판독명 → 지목(전·답·과). 시설·미상은 null */
export function interpretJimokCode(code?: string | null, name?: string | null): "전" | "답" | "과" | null {
  const key = (code ?? "").trim();
  if (key in FARMMAP_INTERPRET_JIMOK) return FARMMAP_INTERPRET_JIMOK[key];
  return normalizeJimok(name ?? null);
}

/** 지번 문자열("379-2답") → "379-2" */
export function jibunOfLnm(lnm?: string | null): string {
  return (lnm ?? "").replace(/[^0-9-]/g, "").replace(/^-+|-+$/g, "");
}

interface ProjectionParams {
  a: number;
  f: number;
  e2: number;
  ep2: number;
  lat0: number;
  lon0: number;
  k0: number;
  fe: number;
  fn: number;
}

/** Korea 2000 / Unified CS (GRS80 TM, lat0=38, lon0=127.5, k=0.9996, FE=1,000,000, FN=2,000,000) */
const K2000: ProjectionParams = (() => {
  const a = 6378137.0;
  const f = 1 / 298.257222101;
  const e2 = f * (2 - f);
  return {
    a,
    f,
    e2,
    ep2: e2 / (1 - e2),
    lat0: (38 * Math.PI) / 180,
    lon0: (127.5 * Math.PI) / 180,
    k0: 0.9996,
    fe: 1000000,
    fn: 2000000,
  };
})();

function meridianArc(phi: number, p: ProjectionParams): number {
  const { a, e2 } = p;
  return (
    a *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi))
  );
}

/** WGS84 → EPSG:5179 (미터 단위) */
export function wgs84ToEpsg5179(lat: number, lng: number): { x: number; y: number } {
  const p = K2000;
  const rad = Math.PI / 180;
  const phi = lat * rad;
  const lam = lng * rad;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const N = p.a / Math.sqrt(1 - p.e2 * sinPhi ** 2);
  const T = Math.tan(phi) ** 2;
  const C = p.ep2 * cosPhi ** 2;
  const A = cosPhi * (lam - p.lon0);
  const x =
    p.k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T ** 2 + 72 * C - 58 * p.ep2) * A ** 5) / 120) +
    p.fe;
  const y =
    p.k0 *
      (meridianArc(phi, p) -
        meridianArc(p.lat0, p) +
        N *
          Math.tan(phi) *
          (A ** 2 / 2 +
            ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 +
            ((61 - 58 * T + T ** 2 + 600 * C - 330 * p.ep2) * A ** 6) / 720)) +
    p.fn;
  return { x, y };
}

/** EPSG:5179 → WGS84 (필지 중심 좌표 표시용) */
export function epsg5179ToWgs84(x: number, y: number): { lat: number; lng: number } {
  const p = K2000;
  const e1 = (1 - Math.sqrt(1 - p.e2)) / (1 + Math.sqrt(1 - p.e2));
  // y = k0·(M(φ) − M(lat0)) + FN 이므로 M(φ) = M(lat0) + (y − FN)/k0 로 되돌린 뒤 표준 역변환을 쓴다.
  const meridian = meridianArc(p.lat0, p) + (y - p.fn) / p.k0;
  const mu = meridian / (p.a * (1 - p.e2 / 4 - (3 * p.e2 ** 2) / 64 - (5 * p.e2 ** 3) / 256));
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const sinPhi1 = Math.sin(phi1);
  const cosPhi1 = Math.cos(phi1);
  const tanPhi1 = Math.tan(phi1);
  const C1 = p.ep2 * cosPhi1 ** 2;
  const T1 = tanPhi1 ** 2;
  const N1 = p.a / Math.sqrt(1 - p.e2 * sinPhi1 ** 2);
  const R1 = (p.a * (1 - p.e2)) / (1 - p.e2 * sinPhi1 ** 2) ** 1.5;
  const D = (x - p.fe) / (N1 * p.k0);

  const phi =
    phi1 -
    ((N1 * tanPhi1) / R1) *
      (D ** 2 / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * p.ep2) * D ** 4) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * p.ep2 - 3 * C1 ** 2) * D ** 6) / 720);
  const lam =
    p.lon0 +
    (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * p.ep2 + 24 * T1 ** 2) * D ** 5) / 120) /
      cosPhi1;

  return { lat: (phi * 180) / Math.PI, lng: (lam * 180) / Math.PI };
}

type Position = [number, number];

/** 팜맵 fmapBdcrd(MultiPolygon/Polygon GeoJSON, EPSG:5179) → 링 목록 */
export function bdcrdRings(bdcrd: unknown): Position[][] {
  const record = asRecord(bdcrd);
  if (!record) return [];
  const coordinates = record.coordinates;
  if (!Array.isArray(coordinates)) return [];

  const rings: Position[][] = [];
  const pushRing = (ring: unknown): void => {
    if (!Array.isArray(ring)) return;
    const points: Position[] = [];
    for (const point of ring) {
      if (Array.isArray(point) && point.length >= 2 && typeof point[0] === "number" && typeof point[1] === "number") {
        points.push([point[0], point[1]]);
      }
    }
    if (points.length >= 3) rings.push(points);
  };

  if (record.type === "Polygon") {
    for (const ring of coordinates as unknown[]) pushRing(ring);
  } else {
    // MultiPolygon: [ [ ring, ... ], ... ]
    for (const polygon of coordinates as unknown[]) {
      if (!Array.isArray(polygon)) continue;
      pushRing((polygon as unknown[])[0]);
    }
  }
  return rings;
}

/** 링 면적(㎡) — EPSG:5179 좌표는 미터 단위이므로 shoelace 그대로 사용 */
export function ringAreaM2(ring: Position[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return Math.abs(sum) / 2;
}

/** 다중 링 합산 면적(㎡) */
export function polygonAreaM2(rings: Position[][]): number {
  return rings.reduce((total, ring) => total + ringAreaM2(ring), 0);
}

/** 점(x, y) → 링 경계 최단거리(m) */
export function edgeDistanceM(rings: Position[][], x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (const ring of rings) {
    const closed = isClosed(ring);
    const count = closed ? ring.length - 1 : ring.length;
    for (let i = 0; i < count; i += 1) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[(i + 1) % ring.length];
      const distance = pointSegmentDistance(x, y, ax, ay, bx, by);
      if (distance < best) best = distance;
    }
  }
  return Number.isFinite(best) ? best : Number.NaN;
}

function isClosed(ring: Position[]): boolean {
  return ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
}

function pointSegmentDistance(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lengthSq));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

/**
 * 두 필지 경계 사이 최단거리(m) — "인접" 판정은 건물 필지 경계와 이웃 필지 경계 사이 거리로 본다.
 * (지번 중심점 기준 거리는 필지 크기에 따라 수십 m 왜곡되므로 보조값으로만 쓴다)
 */
export function ringToRingDistance(a: Position[][], b: Position[][]): number {
  if (a.length === 0 || b.length === 0) return Number.NaN;
  let best = Number.POSITIVE_INFINITY;
  // 경계가 맞닿으면 0, 떨어져 있으면 꼭짓점-변 거리의 최솟값이 두 다각형의 최단거리다.
  for (const ringA of a) {
    for (const ringB of b) {
      for (const [x, y] of ringA) {
        const distance = edgeDistanceM([ringB], x, y);
        if (distance < best) best = distance;
      }
      for (const [x, y] of ringB) {
        const distance = edgeDistanceM([ringA], x, y);
        if (distance < best) best = distance;
      }
    }
  }
  return Number.isFinite(best) ? best : Number.NaN;
}

/** 링 무게중심(EPSG:5179) — 면적 가중, 퇴화 시 정점 평균 */
export function ringCentroid(ring: Position[]): { x: number; y: number } | null {
  if (ring.length < 3) return null;
  let twiceArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    const cross = x1 * y2 - x2 * y1;
    twiceArea += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  if (Math.abs(twiceArea) < 1e-9) {
    const avg = ring.reduce((acc, [px, py]) => ({ x: acc.x + px, y: acc.y + py }), { x: 0, y: 0 });
    return { x: avg.x / ring.length, y: avg.y / ring.length };
  }
  return { x: cx / (3 * twiceArea), y: cy / (3 * twiceArea) };
}

export interface FarmmapSourceOptions {
  /** 지번→좌표 지오코딩용 카카오 REST 키 (없으면 좌표를 이미 아는 경우만 조회 가능) */
  kakaoKey?: string;
  /** 호출 간 최소 간격(ms) — data.go.kr 초당 한도 보호 */
  limiterMs?: number;
  /** 후보 1건당 경계(상세) 조회 상한 — 응답이 1콜 ≈ 1초라 서버리스 시간 예산을 지키려고 제한한다 */
  maxDetails?: number;
  /** 반경 API 조회 여유(m) — 경계에 붙은 이웃 필지가 빠지지 않게 조회 반경을 넓힌다 (기본 20) */
  radiusPadding?: number;
  /** 테스트 주입용 fetch 대체 */
  request?: (url: string) => Promise<string>;
  timeoutMs?: number;
}

/**
 * 팜맵 반경 조회 결과(경계 없음) + 상세 조회 결과(경계 있음)를 합쳐 인접 농지 필지로 만든다.
 * 순수 함수 — 네트워크 없이 단위 테스트한다.
 */
export function buildFarmlandParcels(params: {
  items: FarmmapItem[];
  details: Map<string, FarmmapItem>;
  center: { x: number; y: number };
  radiusM: number;
  ownPnu: string | null;
  /** 건물(자기) 필지 경계 — 있으면 경계↔경계 거리로 인접을 판정한다 */
  originRings?: Position[][];
  fallbackLegalDongName: string;
}): FarmlandParcel[] {
  const { items, details, center, radiusM, ownPnu, originRings, fallbackLegalDongName } = params;
  const seen = new Set<string>();
  const parcels: FarmlandParcel[] = [];

  for (const item of items) {
    const pnu = normalizePnu(item.pnuLnmCd ?? null);
    if (!pnu) continue;
    if (ownPnu && pnu === ownPnu) continue;
    const jimok = interpretJimokCode(item.intprCd, item.intprNm);
    if (!jimok) continue;
    // 같은 PNU가 판독에 따라 여러 건 올 수 있다(예: 밭 + 시설). 전·답·과 판독을 먼저 채택한다.
    if (seen.has(pnu)) continue;
    seen.add(pnu);

    const detail = details.get(item.fmapInnb ?? "") ?? item;
    const rings = bdcrdRings(detail.fmapBdcrd ?? item.fmapBdcrd);
    let distance = Number.NaN;
    if (rings.length > 0) {
      const boundaryDistance = originRings && originRings.length > 0 ? ringToRingDistance(originRings, rings) : Number.NaN;
      distance = Number.isFinite(boundaryDistance) ? boundaryDistance : edgeDistanceM(rings, center.x, center.y);
    }
    if (Number.isFinite(distance) && distance > radiusM + 0.5) continue; // API 반경 필터는 폴리곤 교차 기준 — 경계 거리로 다시 자른다

    const centroid = rings.length > 0 ? ringCentroid(rings[0]) : null;
    const geo = centroid ? epsg5179ToWgs84(centroid.x, centroid.y) : null;

    parcels.push({
      pnu,
      legalDongCode: pnu.slice(0, 10),
      legalDongName: item.lglEmdNm ?? fallbackLegalDongName,
      jibun: jibunOfLnm(item.lnm),
      jimok,
      areaM2: rings.length > 0 ? Math.round(polygonAreaM2(rings) * 10) / 10 : 0,
      distanceM: Number.isFinite(distance) ? Math.round(distance * 10) / 10 : radiusM,
      lat: geo ? Math.round(geo.lat * 1e6) / 1e6 : null,
      lng: geo ? Math.round(geo.lng * 1e6) / 1e6 : null,
      sourceStatus: "verified" as DataStatus,
    });
  }

  parcels.sort((a, b) => a.distanceM - b.distanceM);
  return parcels;
}

export class FarmmapParcelSource implements ParcelSource {
  readonly name = "팜맵 판독(농경지 전자지도)";
  readonly kind = "farmmap" as const;
  readonly live = true;
  private readonly limiter: RateLimiter;
  private readonly maxDetails: number;
  private readonly radiusPadding: number;
  private readonly request: (url: string) => Promise<string>;
  private readonly timeoutMs: number;

  constructor(
    private readonly serviceKey: string,
    private readonly options: FarmmapSourceOptions = {},
  ) {
    this.limiter = new RateLimiter(options.limiterMs ?? 160);
    this.maxDetails = Math.max(1, options.maxDetails ?? 8);
    this.radiusPadding = options.radiusPadding ?? 20;
    this.timeoutMs = options.timeoutMs ?? 9000;
    this.request =
      options.request ??
      ((url: string) => fetchText(url, { headers: { Accept: "application/json" } }, { timeoutMs: this.timeoutMs, retries: 1, baseDelayMs: 250 }));
  }

  private async call(path: string, params: Record<string, string>): Promise<FarmmapPayload> {
    await this.limiter.wait();
    const query = new URLSearchParams({ serviceKey: this.serviceKey, type: "json", ...params });
    const text = await this.request(`${BASE}${path}?${query.toString()}`);
    return parseFarmmapPayload(text);
  }

  /** 지번 주소 → 좌표. 브이월드 대신 카카오 주소검색(이미 보유한 키, 일 10만건 무료)을 쓴다. */
  async geocode(address: string): Promise<{ lat: number; lng: number } | null> {
    if (!this.options.kakaoKey || !address.trim()) return null;
    const trimmed = address.trim();
    const variants = [trimmed];
    // "충청북도 진천군 …" 처럼 시도가 붙은 주소가 실패하면 시도를 떼고 한 번 더 시도한다.
    const withoutSido = trimmed.replace(/^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)(특별시|광역시|특별자치시|특별자치도|도)?\s+/u, "");
    if (withoutSido !== trimmed) variants.push(withoutSido);

    for (const query of variants) {
      try {
        const response = await fetch(
          `${KAKAO_ADDRESS_URL}?query=${encodeURIComponent(query)}`,
          { headers: { Authorization: `KakaoAK ${this.options.kakaoKey}` }, signal: AbortSignal.timeout(7000) },
        );
        if (!response.ok) continue;
        const data = (await response.json()) as { documents?: { x?: string; y?: string }[] };
        const doc = data.documents?.[0];
        if (doc?.x && doc?.y) {
          const lat = Number(doc.y);
          const lng = Number(doc.x);
          if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
        }
      } catch {
        // 다음 표기 시도
      }
    }
    return null;
  }

  /** 반경 조회 — 통신 실패(타임아웃)는 예외 대신 null 로 돌려 호출자가 반경을 바꿔 재시도하게 한다. */
  private async callArea(center: { x: number; y: number }, radius: number): Promise<FarmmapPayload | null> {
    try {
      return await this.call("/getAreaBasedFarmmapInfo", {
        positionX: center.x.toFixed(3),
        positionY: center.y.toFixed(3),
        radius: String(radius),
        numOfRows: "100",
        pageNo: "1",
      });
    } catch {
      return null;
    }
  }

  async findNearby(query: NearbyQuery): Promise<ParcelSearchResult> {
    let lat = query.lat;
    let lng = query.lng;

    if (lat === null || lng === null) {
      const point =
        (await this.geocode(query.address)) ??
        (query.jibun ? await this.geocode(`${query.legalDongName} ${query.jibun}`) : null);
      if (point) {
        lat = point.lat;
        lng = point.lng;
      }
    }

    if (lat === null || lng === null) {
      return {
        parcels: [],
        status: "manual_needed",
        message: "좌표 확보 실패 — 카카오 주소검색으로 지번 좌표를 얻지 못해 팜맵 반경 조회를 하지 못했습니다",
      };
    }

    const radius = Math.min(Math.max(Math.round(query.radiusM), 1), 1000);
    // 반경 API 는 "필지 폴리곤이 원과 교차" 기준이라, 건물 필지가 크면 경계에 붙은 이웃이 빠진다.
    // 조금 넓게(기본 +20m) 조회한 뒤 경계 사이 거리로 radiusM 이내만 남긴다.
    const searchRadius = Math.min(radius + Math.max(this.radiusPadding, 0), 1000);
    const center = wgs84ToEpsg5179(lat, lng);

    try {
      // 넓힌 반경(경계에 붙은 이웃 포함)으로 먼저 조회하고, 응답이 늦거나 실패하면 원래 반경으로 한 번 더 시도한다.
      // (일부 밀집 지역은 넓은 반경에서 응답이 20~30초 걸리거나 NODATA 를 돌려준다)
      let areaPayload = await this.callArea(center, searchRadius);
      if ((areaPayload === null || areaPayload.error || areaPayload.items.length === 0) && searchRadius !== radius) {
        const retry = await this.callArea(center, radius);
        if (retry && !retry.error && retry.items.length > 0) areaPayload = retry;
        else if (areaPayload === null) areaPayload = retry;
      }

      if (areaPayload === null) {
        return { parcels: [], status: "api_error", message: `팜맵 반경 조회 실패(응답 없음) — ${radius}m` };
      }
      if (areaPayload.error) {
        return { parcels: [], status: "api_error", message: areaPayload.error };
      }

      const items = areaPayload.items;
      if (items.length === 0) {
        return {
          parcels: [],
          status: "verified",
          message: `팜맵 판독 반경 ${radius}m 내 농경지 판독 없음 (${areaPayload.resultMsg ?? "NODATA"})`,
        };
      }

      // 판독이 전·답·과인 후보만 남기고(중복 PNU 제거) 상한까지 경계를 조회한다.
      const ownPnu = normalizePnu(query.pnu);
      const drafts: FarmmapItem[] = [];
      const seen = new Set<string>();
      for (const item of items) {
        const pnu = normalizePnu(item.pnuLnmCd ?? null);
        if (!pnu || (ownPnu && pnu === ownPnu)) continue;
        if (!interpretJimokCode(item.intprCd, item.intprNm)) continue;
        if (seen.has(pnu)) continue;
        seen.add(pnu);
        drafts.push(item);
      }

      // 자기(건물) 필지 경계를 한 번 받아 두면 "경계↔경계" 거리로 인접을 판정할 수 있다(1콜 추가).
      let originRings: Position[][] = [];
      if (ownPnu) {
        try {
          const ownPayload = await this.call("/getPnuBasedFarmmapInfo", { pnuCode: ownPnu });
          if (!ownPayload.error) originRings = bdcrdRings(ownPayload.items[0]?.fmapBdcrd);
        } catch {
          originRings = [];
        }
      }

      const details = new Map<string, FarmmapItem>();
      let detailFailures = 0;
      for (const draft of drafts.slice(0, this.maxDetails)) {
        if (!draft.fmapInnb) continue;
        try {
          const detailPayload = await this.call("/getIdBasedFarmmapInfo", { id: draft.fmapInnb });
          if (detailPayload.error) {
            detailFailures += 1;
            continue;
          }
          const detail = detailPayload.items[0];
          if (detail) details.set(draft.fmapInnb, detail);
        } catch {
          detailFailures += 1;
        }
      }

      const parcels = buildFarmlandParcels({
        items: drafts,
        details,
        center,
        radiusM: radius,
        ownPnu,
        originRings,
        fallbackLegalDongName: query.legalDongName,
      });

      const trimmed = drafts.length > this.maxDetails ? drafts.length - this.maxDetails : 0;
      const notes: string[] = [];
      if (trimmed > 0) notes.push(`경계 미조회 ${trimmed}필지`);
      if (detailFailures > 0) notes.push(`상세 조회 실패 ${detailFailures}건`);

      return {
        parcels,
        status: "verified",
        message: `팜맵 판독 반경 ${radius}m 내 전·답·과 ${parcels.length}필지 — ${
          originRings.length > 0 ? "필지 경계 사이 거리" : "지번 중심에서 경계까지 거리"
        } 기준${searchRadius !== radius ? ` · 조회 반경 ${searchRadius}m` : ""} (판독 ${items.length}건${notes.length > 0 ? ` · ${notes.join(" · ")}` : ""})`,
      };
    } catch (error) {
      return {
        parcels: [],
        status: "api_error",
        message: error instanceof Error ? error.message : "팜맵 조회 실패",
      };
    }
  }
}
