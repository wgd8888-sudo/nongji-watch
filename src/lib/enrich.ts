import { createAdapters, type AdapterBundle } from "./adapters";
import { createStore, type CandidateStore } from "./store";
import { selectAdjacentFarmlands } from "./filter";
import { farmlandStatsOf } from "./farmland";
import { scoreCandidate } from "./scoring";
import { mapWithConcurrency } from "./async";
import { DEFAULT_RADIUS_M } from "./constants";
import { ensurePnu } from "./pnu";
import { compareCandidatePriority } from "./priority";
import { validPoint, type MapPoint } from "./coords";
import type { Candidate, LandSourceKind } from "./types";

/**
 * 인접 농지(필지) 보강 — 팜맵은 응답이 1콜당 ~1초라 후보 73건 × (반경 1콜 + 상세 최대 4콜)을
 * 한 번의 서버리스 호출(60초)에서 다 채울 수 없다.
 * 그래서 파이프라인은 시간 예산 안에서 채우고 나머지를 "수집 대기(pending)"로 남기며,
 * 이 모듈이 남은 후보를 배치로 이어서 채운 뒤 점수를 다시 계산해 저장한다(재개 가능).
 */

export interface EnrichOptions {
  /** 대상 시군구 코드 (없으면 전체) */
  regionCodes?: string[];
  /** 한 번에 처리할 후보 상한 (기본 200) */
  limit?: number;
  /** 인접 반경 m (기본 30) */
  radiusM?: number;
  /** 이번 호출의 시간 예산 ms (기본 45000 — Vercel Hobby 60초 안쪽) */
  budgetMs?: number;
}

export interface EnrichDeps {
  adapters?: AdapterBundle;
  store?: CandidateStore;
  now?: () => Date;
}

export interface EnrichItemResult {
  id: string;
  sigunguName: string;
  legalDongName: string;
  jibun: string;
  buildingName: string;
  parcels: number;
  nearestM: number | null;
  score: number;
  status: string;
}

export interface EnrichResult {
  ok: boolean;
  /** 인접 농지 소스 종류 (farmmap·vworld) */
  source: LandSourceKind | null;
  processed: number;
  withFarmland: number;
  parcels: number;
  failures: number;
  remaining: number;
  total: number;
  /** 이번 호출에서 후보 자체 좌표를 새로 저장한 건수 (카카오 주소 검색) */
  coordsUpdated: number;
  /** 좌표가 없어 지오코딩하지 못한 건수 */
  coordsMissing: number;
  /** 아직 좌표가 없는 후보 수 (다시 호출하면 이어서 채운다) */
  coordsRemaining: number;
  durationMs: number;
  messages: string[];
  items: EnrichItemResult[];
}

/** 아직 인접 농지를 실데이터로 채우지 못한 후보인가 */
export function needsFarmland(candidate: Candidate, source: LandSourceKind | null): boolean {
  if (!source) return false;
  return candidate.landStatus !== "verified" || candidate.landSource !== source;
}

function clampRadius(value: number | undefined): number {
  if (!Number.isFinite(value ?? Number.NaN)) return DEFAULT_RADIUS_M;
  return Math.min(Math.max(Math.round(value as number), 10), 1000);
}

export async function enrichFarmlands(
  options: EnrichOptions = {},
  deps: EnrichDeps = {},
): Promise<EnrichResult> {
  const startedMs = Date.now();
  const nowFn = deps.now ?? (() => new Date());
  const adapters =
    deps.adapters ??
    createAdapters({
      dataGoKrKey: process.env.DATA_GO_KR_API_KEY,
      vworldKey: process.env.VWORLD_API_KEY,
      vworldDomain: process.env.VWORLD_DOMAIN,
      kakaoRestKey: process.env.KAKAO_REST_API_KEY,
      naverClientId: process.env.NAVER_CLIENT_ID,
      naverClientSecret: process.env.NAVER_CLIENT_SECRET,
      naverHubClientId: process.env.NAVER_API_HUB_CLIENT_ID,
      naverHubClientSecret: process.env.NAVER_API_HUB_CLIENT_SECRET,
      googleMapsKey: process.env.GOOGLE_MAPS_API_KEY,
    });

  if (!adapters.parcels.live) {
    throw new Error(
      "인접 농지 소스가 연동되지 않았습니다 — DATA_GO_KR_API_KEY(팜맵) 또는 VWORLD_API_KEY 가 필요합니다.",
    );
  }
  const source = adapters.status.parcels.kind ?? null;
  const store = deps.store ?? createStore();
  const radiusM = clampRadius(options.radiusM);
  const budgetMs = Math.min(
    Math.max(options.budgetMs ?? Number(process.env.ENRICH_TIME_BUDGET_MS ?? 45000), 5000),
    55000,
  );
  const deadline = Date.now() + budgetMs;
  const messages: string[] = [];

  const all = await store.list();
  const inScope = all.filter(
    (candidate) =>
      !options.regionCodes || options.regionCodes.length === 0 || options.regionCodes.includes(candidate.sigunguCode),
  );
  const pendingAll = inScope.filter((candidate) => needsFarmland(candidate, source));
  // 현장 확인 우선순위가 높은 후보부터 채운다(검증+차량유입 높은 업종 우선).
  pendingAll.sort(compareCandidatePriority);
  const targets = pendingAll.slice(0, options.limit ?? 200);

  // ── 후보 자체 좌표 보강 ──────────────────────────────────
  // 옛 문서(좌표 저장 전 수집분)는 지번 주소를 카카오 주소 검색(무료)으로 지오코딩해 좌표를 저장한다.
  // 그러면 지도 링크가 주소 검색 대신 후보 지점으로 열리고, 로드뷰도 인접 필지 대신 후보 지점을 쓴다.
  // 점수·인접 필지는 건드리지 않는다(좌표만 더하는 갱신).
  const coordTargets = inScope
    .filter((candidate) => validPoint(candidate.lat, candidate.lng) === null && candidate.address?.trim())
    .slice(0, 120);
  const coordPoints = new Map<string, MapPoint>();
  const coordUpdates: Candidate[] = [];
  let coordsMissing = 0;
  // 인접 농지 조회 시간을 남겨 둔다.
  const coordDeadline = deadline - Math.min(20000, Math.round(budgetMs / 2));

  await mapWithConcurrency(coordTargets, 6, async (candidate) => {
    if (Date.now() >= coordDeadline) return;
    try {
      const point = await adapters.parcels.geocode(candidate.address);
      if (!point) {
        coordsMissing += 1;
        return;
      }
      coordPoints.set(candidate.id, point);
      coordUpdates.push({
        ...candidate,
        lat: point.lat,
        lng: point.lng,
        coordSource: "kakao",
        coordPrecision: "address",
        lastSeenAt: nowFn().toISOString(),
      });
    } catch {
      coordsMissing += 1;
    }
  });

  if (coordUpdates.length > 0) {
    await store.upsert(coordUpdates, { incrementSeen: false });
  }
  const coordsUpdated = coordUpdates.length;
  const coordsRemaining = inScope.filter((candidate) =>
    validPoint(candidate.lat, candidate.lng) === null && !coordPoints.has(candidate.id) && candidate.address?.trim(),
  ).length;

  const updated: Candidate[] = [];
  const items: EnrichItemResult[] = [];
  let parcels = 0;
  let failures = 0;

  await mapWithConcurrency(targets, 4, async (candidate) => {
    if (Date.now() >= deadline) return;
    const pnu = ensurePnu({
      pnu: candidate.pnu,
      legalDongCode: candidate.legalDongCode,
      jibun: candidate.jibun,
    });
    // 후보 자체 좌표가 있으면 그 지점으로 반경 조회(어댑터 재지오코딩 생략), 없으면 이번에 얻은 좌표를 넘긴다.
    const stored = validPoint(candidate.lat, candidate.lng);
    const known = stored ?? coordPoints.get(candidate.id) ?? null;
    let coordinate: { lat: number; lng: number; coordSource: "kakao"; coordPrecision: "address" } | null = null;
    if (!known && candidate.address?.trim()) {
      try {
        const point = await adapters.parcels.geocode(candidate.address);
        if (point) {
          coordinate = { ...point, coordSource: "kakao", coordPrecision: "address" };
          coordPoints.set(candidate.id, point);
        }
      } catch {
        // 좌표 없이 어댑터가 지번으로 다시 시도한다.
      }
    }
    const point = known ?? (coordinate ? { lat: coordinate.lat, lng: coordinate.lng } : null);
    try {
      const result = await adapters.parcels.findNearby({
        pnu,
        address: candidate.address,
        jibun: candidate.jibun,
        legalDongCode: candidate.legalDongCode,
        legalDongName: candidate.legalDongName,
        lat: point?.lat ?? null,
        lng: point?.lng ?? null,
        radiusM,
      });

      if (result.status === "api_error") failures += 1;
      const adjacent = selectAdjacentFarmlands(result.parcels, pnu, radiusM);
      const farmlandStats = farmlandStatsOf(adjacent);
      const score = scoreCandidate({
        poi: candidate.poi,
        platAreaM2: candidate.platAreaM2,
        totalFloorAreaM2: candidate.totalFloorAreaM2,
        buildingAreaM2: candidate.buildingAreaM2,
        farmlands: adjacent,
        landStatus: result.status,
      });
      const next: Candidate = {
        ...candidate,
        farmlands: adjacent,
        farmlandStats,
        score,
        landStatus: result.status,
        landSource: source ?? undefined,
        // 좌표를 이번에 얻었으면 저장하고, 이미 있으면 그대로 둔다(위 `coordUpdates`에서 채운 값 포함).
        ...(coordinate
          ? { lat: coordinate.lat, lng: coordinate.lng, coordSource: coordinate.coordSource, coordPrecision: coordinate.coordPrecision }
          : {}),
        lastSeenAt: nowFn().toISOString(),
      };
      updated.push(next);
      parcels += adjacent.length;
      items.push({
        id: candidate.id,
        sigunguName: candidate.sigunguName,
        legalDongName: candidate.legalDongName,
        jibun: candidate.jibun,
        buildingName: candidate.buildingName,
        parcels: adjacent.length,
        nearestM: farmlandStats.nearestM,
        score: score.score,
        status: result.status,
      });
    } catch (error) {
      failures += 1;
      messages.push(
        `${candidate.address}: 인접 농지 조회 실패 — ${error instanceof Error ? error.message : "알 수 없는 오류"}`,
      );
    }
  });

  if (updated.length > 0) {
    await store.upsert(updated, { incrementSeen: false });
  }

  const withFarmland = items.filter((item) => item.parcels > 0).length;
  const remaining = Math.max(pendingAll.length - updated.length, 0);
  messages.unshift(
    `인접 농지 ${source === "farmmap" ? "팜맵 판독" : "연속지적도"} 반경 ${radiusM}m — ${updated.length}건 채움` +
      ` (인접 농지 있음 ${withFarmland}건 · 필지 ${parcels}개` +
      `${failures > 0 ? ` · 실패 ${failures}건` : ""}${remaining > 0 ? ` · 남음 ${remaining}건` : ""})`,
  );
  if (coordsUpdated > 0 || coordsMissing > 0) {
    messages.push(
      `후보 자체 좌표 — ${coordsUpdated}건 저장(카카오 주소 검색)` +
        `${coordsMissing > 0 ? ` · 지오코딩 실패 ${coordsMissing}건` : ""}` +
        `${coordsRemaining > 0 ? ` · 남음 ${coordsRemaining}건` : ""}`,
    );
  }
  if (remaining > 0) {
    messages.push("남은 후보는 같은 요청을 한 번 더 보내면 이어서 채웁니다(시간 예산 때문).");
  }

  return {
    ok: true,
    source,
    processed: updated.length,
    withFarmland,
    parcels,
    failures,
    remaining,
    total: all.length,
    coordsUpdated,
    coordsMissing,
    coordsRemaining,
    durationMs: Date.now() - startedMs,
    messages,
    items,
  };
}
