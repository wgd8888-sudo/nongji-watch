import type {
  Candidate,
  DataMode,
  DataStatus,
  FarmlandParcel,
  PipelineOptions,
  RegionSyncView,
  RunSummary,
  StageLog,
} from "../types";
import { normalizeOptions } from "../config/options";
import { NO_BUILDING_NAME } from "../constants";
import { compareCandidatePriority } from "../priority";
import { resolveDateRange, isWithinRange, formatISODate } from "../date-range";
import { createAdapters, type AdapterBundle } from "../adapters";
import type { CollectContext } from "../adapters/types";
import { filterSmallFacilities, m2ToPyeong, selectAdjacentFarmlands } from "../filter";
import { farmlandStatsOf } from "../farmland";
import { ensurePnu } from "../pnu";
import { scoreCandidate } from "../scoring";
import { createRegionSync, createStore, type CandidateStore } from "../store";
import { LocalJsonStore } from "../store/local";
import type { CachedDong, RegionAcquireResult, RegionSyncStore } from "../store/region-sync";
import { earliestNextSync, regionSyncLockMs, regionSyncTtlHours, regionSyncTtlMs, toRegionSyncView } from "../store/region-sync";
import { ensureRegion } from "../config/regions";
import { candidateCoordinateOf } from "../coords";
import { mapWithConcurrency } from "../async";
import { formatDateTime } from "../format";
import type { BuildingRecord, LandSourceKind, PoiSummary } from "../types";

const MAX_CANDIDATES_PER_RUN = 150;
/** 실행당 건축물대장 상세 조회 상한 (호출 한도 보호) */
const MAX_REGISTER_CHECKS = 40;
/** 외부 호출 동시 실행 수 (공공데이터·지도 API 모두 6 이하로 유지) */
const IO_CONCURRENCY = 6;
/** 인접 필지 조회 동시 실행 수 — 응답이 1콜 ≈ 1초라 4개로 제한한다 */
const PARCEL_CONCURRENCY = 4;
/**
 * 인접 농지 수집 방식의 버전 — 시군구 24시간 캐시(sourceKey)에 함께 저장된다.
 * 수집 결과의 의미가 바뀌는 변경(예: 거리 기준·POI 검증 순서) 때 올리면 캐시가 자동으로 무효화된다.
 * v1: 팜맵 최초 연동 · v2: POI 검증을 필지 조회보다 먼저 실행(필지 조회가 시간을 다 쓰던 문제 수정)
 */
const LAND_SOURCE_VERSION = "v2";
/**
 * 함수 전체 시간 예산. Vercel Hobby는 함수 실행이 최대 60초이므로,
 * 예산을 넘기면 남은 상세 검증을 건너뛰고 수집·저장된 결과로 정상 응답한다(504 방지).
 */
const DEFAULT_TIME_BUDGET_MS = 50000;

export interface RunDeps {
  adapters?: AdapterBundle;
  store?: CandidateStore;
  regionSync?: RegionSyncStore;
  now?: () => Date;
  /** 단위 테스트 전용 — 운영 경로에서는 넘기지 않는다. */
  allowMock?: boolean;
}

function newRunId(now: Date): string {
  const stamp = now.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  const rand = Math.random().toString(36).slice(2, 6);
  return `run-${stamp}-${rand}`;
}

function emptyPoiStats(): PoiSummary {
  return {
    status: "manual_needed",
    matchedCount: 0,
    respondedCount: 0,
    primaryName: null,
    primaryCategory: null,
    providers: [],
    checkedAt: new Date().toISOString(),
  };
}

function buildCandidate(params: {
  record: BuildingRecord;
  farmlands: FarmlandParcel[];
  landStatus: DataStatus;
  landSource?: LandSourceKind;
  poi: PoiSummary;
  runId: string;
  nowISO: string;
}): Candidate {
  const { record, farmlands, landStatus, landSource, poi, runId, nowISO } = params;
  const sigunguName = record.sigunguCode ? ensureRegion(record.sigunguCode).name : "";
  const pnu = ensurePnu(record);
  const id = pnu ?? `rec-${record.sigunguCode || "00000"}-${record.sourceId}`;
  const platAreaPyeong = m2ToPyeong(record.platAreaM2);
  // 후보 자체 좌표: POI 장소 매칭 좌표(정확) → 지번 주소 지오코딩 좌표(이번 실행에서 확보한 record 좌표)
  const coordinate = candidateCoordinateOf({ poi, lat: record.lat, lng: record.lng });
  const farmlandStats = farmlandStatsOf(farmlands);
  const score = scoreCandidate({
    poi,
    platAreaM2: record.platAreaM2,
    totalFloorAreaM2: record.totalFloorAreaM2,
    buildingAreaM2: record.buildingAreaM2,
    farmlands,
    landStatus,
  });

  return {
    id,
    pnu,
    sigunguCode: record.sigunguCode,
    sigunguName,
    legalDongCode: record.legalDongCode,
    legalDongName: record.legalDongName,
    jibun: record.jibun,
    address: record.address,
    buildingName: record.buildingName || NO_BUILDING_NAME,
    mainUseName: record.mainUseName,
    detailUseName: record.detailUseName,
    permitType: record.permitType,
    permitDate: record.permitDate,
    platAreaM2: Math.round(record.platAreaM2 * 10) / 10,
    totalFloorAreaM2: Math.round(record.totalFloorAreaM2 * 10) / 10,
    buildingAreaM2: Math.round(record.buildingAreaM2 * 10) / 10,
    floorCount: record.floorCount,
    platAreaPyeong,
    poi,
    lat: coordinate?.lat ?? null,
    lng: coordinate?.lng ?? null,
    coordSource: coordinate?.coordSource,
    coordPrecision: coordinate?.coordPrecision,
    farmlands,
    landSource,
    farmlandStats,
    score,
    sourceStatus: record.sourceStatus,
    landStatus,
    firstSeenAt: nowISO,
    lastSeenAt: nowISO,
    seenCount: 1,
    lastRunId: runId,
  };
}

function pickDataMode(statuses: DataStatus[], adapters: AdapterBundle): DataMode {
  if (statuses.includes("mock")) return "mock";
  const live = adapters.status;
  const allLive = live.buildings.live && live.parcels.live && live.poi.live;
  if (allLive) return "live";
  if (!live.buildings.live && !live.parcels.live && !live.poi.live) return "unconfigured";
  return "mixed";
}

interface SyncOutcome {
  decisions: RegionAcquireResult[];
  executed: RegionAcquireResult[];
  cached: RegionAcquireResult[];
  skipped: RegionAcquireResult[];
}

/**
 * 시군구별 24시간 캐시 판단.
 * 같은 시군구는 24시간에 한 번만 외부 API를 호출하고, 진행 중(3분 락)·실패 쿨다운도 건너뛴다.
 */
async function decideRegions(params: {
  sync: RegionSyncStore;
  regions: { sigunguCd: string; name: string }[];
  runId: string;
  now: Date;
  /** 현재 실행의 인접 농지 소스 지문 — 저장된 값과 다르면 24시간 캐시를 무시하고 다시 수집한다. */
  sourceKey?: string | null;
  warn: (message: string) => void;
}): Promise<SyncOutcome> {
  const decisions: RegionAcquireResult[] = [];
  for (const region of params.regions) {
    try {
      decisions.push(
        await params.sync.acquire({
          sigunguCd: region.sigunguCd,
          regionName: region.name,
          runId: params.runId,
          now: params.now,
          sourceKey: params.sourceKey,
        }),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "캐시 상태 조회 실패";
      params.warn(`${region.name}: 시군구 캐시 상태를 읽지 못해 이번 실행에서 건너뜁니다 — ${message}`);
      decisions.push({
        sigunguCd: region.sigunguCd,
        regionName: region.name,
        decision: "error",
        state: null,
        lastSyncedAt: null,
        nextAllowedAt: null,
        candidateCount: 0,
        message: `캐시 상태 조회 실패 — ${message}`,
      });
    }
  }
  return {
    decisions,
    executed: decisions.filter((d) => d.decision === "acquired"),
    cached: decisions.filter((d) => d.decision === "cached"),
    skipped: decisions.filter((d) => d.decision === "running" || d.decision === "cooldown" || d.decision === "error"),
  };
}

/**
 * 파이프라인 실행: 캐시 확인 → 수집 → 필터 → 공간 매칭 → POI 검증 → 스코어링 → UPSERT
 * 단계별 실패는 로그에 남기고 가능한 범위에서 계속 진행한다.
 */
export async function runPipeline(rawOptions: Partial<PipelineOptions>, deps: RunDeps = {}): Promise<RunSummary> {
  const nowFn = deps.now ?? (() => new Date());
  const startedAtDate = nowFn();
  const startedMs = Date.now();
  const budgetMs = Number(process.env.PIPELINE_TIME_BUDGET_MS ?? DEFAULT_TIME_BUDGET_MS);
  const deadline = startedMs + (Number.isFinite(budgetMs) && budgetMs > 0 ? budgetMs : DEFAULT_TIME_BUDGET_MS);
  const remainingMs = () => deadline - Date.now();
  const runId = newRunId(startedAtDate);
  const options = normalizeOptions(rawOptions);
  const range = resolveDateRange(options.baseDate, options.months);

  const adapters =
    deps.adapters ??
    createAdapters({
      dataGoKrKey: process.env.DATA_GO_KR_API_KEY,
      vworldKey: process.env.VWORLD_API_KEY,
      vworldDomain: process.env.VWORLD_DOMAIN,
      naverClientId: process.env.NAVER_CLIENT_ID,
      naverClientSecret: process.env.NAVER_CLIENT_SECRET,
      naverHubClientId: process.env.NAVER_API_HUB_CLIENT_ID,
      naverHubClientSecret: process.env.NAVER_API_HUB_CLIENT_SECRET,
      kakaoRestKey: process.env.KAKAO_REST_API_KEY,
      googleMapsKey: process.env.GOOGLE_MAPS_API_KEY,
      allowMock: deps.allowMock,
    });
  const store = deps.store ?? createStore();
  const sync = deps.regionSync ?? createRegionSync();
  const ttlMs = sync.ttlMs ?? regionSyncTtlMs();
  const lockMs = sync.lockMs ?? regionSyncLockMs();

  const stages: StageLog[] = [];
  const warnings: string[] = [];
  const counts = {
    collected: 0,
    filtered: 0,
    withFarmland: 0,
    poiVerified: 0,
    scored: 0,
    inserted: 0,
    updated: 0,
  };

  const addStage = (
    stage: StageLog["stage"],
    status: StageLog["status"],
    message: string,
    count: number | null,
    stageStartedMs: number,
    details: string[] = [],
  ) => {
    stages.push({
      stage,
      status,
      message,
      count,
      durationMs: Date.now() - stageStartedMs,
      at: nowFn().toISOString(),
      details,
    });
  };

  // ── 0. 시군구 24시간 캐시 확인 ────────────────────────────
  const cacheStarted = Date.now();
  const allRegions = options.regionCodes.map((code) => ensureRegion(code));
  const landSourceKey = `${adapters.status.parcels.kind ?? "none"}:${LAND_SOURCE_VERSION}`;
  const outcome = await decideRegions({
    sync,
    regions: allRegions.map((region) => ({ sigunguCd: region.sigunguCd, name: region.name })),
    runId,
    now: startedAtDate,
    sourceKey: landSourceKey,
    warn: (message) => warnings.push(message),
  });

  const executedViews: RegionSyncView[] = [];
  const cachedViews = outcome.cached.map(toRegionSyncView);
  const skippedViews = outcome.skipped.map(toRegionSyncView);

  addStage(
    "cache",
    outcome.executed.length === 0
      ? "skipped"
      : outcome.cached.length > 0 || outcome.skipped.length > 0
        ? "partial"
        : "ok",
    outcome.executed.length === 0
      ? `${outcome.decisions.length}개 시군구 모두 건너뜀 — 외부 API를 호출하지 않았습니다 (캐시 ${outcome.cached.length}곳${
          outcome.skipped.length > 0 ? ` · 진행 중/대기 ${outcome.skipped.length}곳` : ""
        })`
      : `수집 ${outcome.executed.length}곳 · 캐시 ${outcome.cached.length}곳 — 시군구당 ${regionSyncTtlHours(ttlMs)}시간 1회 제한`,
    outcome.executed.length,
    cacheStarted,
    outcome.decisions.map(
      (decision) =>
        `${decision.regionName}(${decision.sigunguCd}): ${decision.message}${
          decision.nextAllowedAt ? ` · 다음 갱신 ${formatDateTime(decision.nextAllowedAt)}` : ""
        }`,
    ),
  );

  const baseSummary = (): Pick<
    RunSummary,
    "runId" | "startedAt" | "finishedAt" | "durationMs" | "options" | "range" | "dataMode" | "landStatus" | "cachedRegions" | "executedRegions" | "skippedRegions" | "nextSyncAt" | "regionSync" | "stages" | "counts" | "warnings" | "candidates"
  > => {
    const finishedAtDate = nowFn();
    return {
      runId,
      startedAt: startedAtDate.toISOString(),
      finishedAt: finishedAtDate.toISOString(),
      durationMs: finishedAtDate.getTime() - startedAtDate.getTime(),
      options,
      range,
      dataMode: pickDataMode([], adapters),
      landStatus: adapters.parcels.live ? "verified" : "unconfigured",
      cachedRegions: cachedViews,
      executedRegions: executedViews,
      skippedRegions: skippedViews,
      nextSyncAt: earliestNextSync([...cachedViews, ...executedViews]),
      regionSync: { ttlHours: regionSyncTtlHours(ttlMs), lockMinutes: Math.round(lockMs / 60000), store: sync.kind },
      stages,
      counts,
      warnings,
      candidates: [],
    };
  };

  // 모든 시군구가 캐시/락에 걸리면 수집 단계를 아예 실행하지 않는다 (외부 API 0회).
  if (outcome.executed.length === 0) {
    for (const stage of ["collect", "filter", "spatial", "poi", "score", "store"] as const) {
      addStage(stage, "skipped", "외부 API 호출 없이 건너뜀 — 기존 실데이터를 표시합니다", 0, Date.now());
    }
    if (!adapters.parcels.live) {
      warnings.push("인접 농지 소스 미연동(DATA_GO_KR_API_KEY 팜맵·VWORLD_API_KEY 없음) — 인접 농지는 조회하지 않았습니다 (가짜 필지 생성 없음).");
    }
    return baseSummary();
  }

  const executedRegions = outcome.executed.map((decision) => ensureRegion(decision.sigunguCd));
  const targetRegions = outcome.executed.map((decision) => decision.sigunguCd);

  // 이전 수집 때 저장한 법정동코드 목록을 넘겨 StanReginCd 재호출을 줄인다.
  const dongCache: Record<string, { dongs: CachedDong[]; source: string; note?: string }> = {};
  for (const decision of outcome.executed) {
    const cachedDongs = decision.state?.dongs;
    if (cachedDongs && cachedDongs.length > 0) {
      dongCache[decision.sigunguCd] = {
        dongs: cachedDongs,
        source: decision.state?.dongSource ?? "publicdata",
        note: "저장된 법정동 목록 사용 (StanReginCd 재호출 없음)",
      };
    }
  }

  const context: CollectContext = {
    regions: executedRegions,
    range,
    allowMock: adapters.usingMock,
    log: (message) => warnings.push(message),
    dongCache,
  };

  // ── 1. 수집 ───────────────────────────────────────────────
  let permits: BuildingRecord[] = [];
  const collectStarted = Date.now();
  let collectError: string | null = null;
  try {
    const collected = await adapters.buildings.fetchPermits(context);
    permits = collected.records;
    counts.collected = permits.length;
    addStage(
      "collect",
      collected.status === "api_error" || collected.status === "unconfigured"
        ? "error"
        : permits.length > 0
          ? "ok"
          : "partial",
      collected.message,
      permits.length,
      collectStarted,
      [
        `소스: ${adapters.buildings.name}`,
        `기간: ${range.from} ~ ${range.to}`,
        `지역: ${context.regions.map((r) => (r.sido ? `${r.sido} ${r.name}` : r.name)).join(", ") || targetRegions.join(", ")}`,
        ...(collected.details ?? []),
      ],
    );
  } catch (error) {
    collectError = error instanceof Error ? error.message : "수집 실패";
    addStage("collect", "error", collectError, 0, collectStarted, [`소스: ${adapters.buildings.name}`]);
  }

  // 기간·지역 필터 (원천이 기간 필터를 지원하지 않는 경우 대비)
  const inScope = permits.filter((record) => {
    if (!record.permitDate) return true;
    if (!isWithinRange(record.permitDate, range)) return false;
    if (targetRegions.length > 0 && record.sigunguCode && !targetRegions.includes(record.sigunguCode)) return false;
    return true;
  });

  // ── 2. 필터 ───────────────────────────────────────────────
  const filterStarted = Date.now();
  const deduped = new Map<string, BuildingRecord>();
  for (const record of inScope) {
    const pnu = ensurePnu(record);
    const key = pnu ?? `${record.sigunguCode}-${record.sourceId}`;
    const existing = deduped.get(key);
    if (!existing) {
      deduped.set(key, { ...record, pnu });
      continue;
    }
    // 같은 필지에 허가·신고·사용승인 등 여러 건이 오면 정보가 많은 쪽(대지면적·허가)을 남긴다.
    const better =
      record.platAreaM2 > existing.platAreaM2 ||
      (record.permitType === "허가" && existing.permitType !== "허가");
    if (better) deduped.set(key, { ...record, pnu });
  }

  const dedupedList = [...deduped.values()];

  // 건축물대장 교차 확인(면적·용도 보강) — 인허가 신고값과 대장값이 다를 수 있다.
  // 후보가 많아도 시간 예산 안에서만 병렬로 확인한다.
  const registerLimit = adapters.buildings.live ? Math.min(MAX_REGISTER_CHECKS, dedupedList.length) : 0;
  let registerChecked = 0;
  let registerFailed = 0;
  if (registerLimit > 0) {
    await mapWithConcurrency(dedupedList.slice(0, registerLimit), IO_CONCURRENCY, async (record) => {
      if (remainingMs() < 15000) return;
      try {
        const detail = await adapters.buildings.fetchRegisterDetail(record, context);
        registerChecked += 1;
        if (detail.status === "api_error") registerFailed += 1;
        if (detail.platAreaM2) record.platAreaM2 = detail.platAreaM2;
        if (detail.totalFloorAreaM2) record.totalFloorAreaM2 = detail.totalFloorAreaM2;
        if (detail.buildingAreaM2) record.buildingAreaM2 = detail.buildingAreaM2;
        if (detail.mainUseName) record.mainUseName = detail.mainUseName;
        if (detail.detailUseName) record.detailUseName = detail.detailUseName;
      } catch {
        registerFailed += 1;
      }
    });
  }

  const { passed, rejected } = filterSmallFacilities(dedupedList, {
    minPlatAreaM2: options.minPlatAreaM2,
    maxPlatAreaM2: options.maxPlatAreaM2,
  });
  counts.filtered = passed.length;

  const rejectSummary = new Map<string, number>();
  for (const { reason } of rejected) {
    const head = reason.replace(/[\d.]+/g, "#").split("<")[0].trim();
    rejectSummary.set(head, (rejectSummary.get(head) ?? 0) + 1);
  }

  addStage(
    "filter",
    passed.length > 0 ? "ok" : "partial",
    `대상 ${inScope.length}건 중 소규모 근린생활시설 ${passed.length}건 선별`,
    passed.length,
    filterStarted,
    [
      `기준: 근린생활시설(1·2종) + 대지 ${options.minPlatAreaM2}~${options.maxPlatAreaM2}㎡ (${m2ToPyeong(
        options.minPlatAreaM2,
      )}~${m2ToPyeong(options.maxPlatAreaM2)}평)`,
      registerLimit > 0
        ? `건축물대장 교차 확인 ${registerChecked}건${registerFailed > 0 ? ` (실패 ${registerFailed}건)` : ""}`
        : "건축물대장: 인허가 데이터만 사용",
      ...[...rejectSummary.entries()].slice(0, 4).map(([reason, count]) => `제외 ${count}건 — ${reason}`),
    ],
  );

  const targets = passed.slice(0, MAX_CANDIDATES_PER_RUN);
  if (passed.length > MAX_CANDIDATES_PER_RUN) {
    warnings.push(
      `이번 실행에서는 상위 ${MAX_CANDIDATES_PER_RUN}건만 상세 검증했습니다 (대상 ${passed.length}건).`,
    );
  }

  // ── 3. 공간 매칭 (좌표 확보 → 지도 POI → 인접 필지) ────────
  const spatialStarted = Date.now();
  let spatialErrors = 0;
  let spatialVerified = 0;
  let spatialPending = 0;
  let geocoded = 0;

  // 3-1. 좌표 확보 — 지도 POI 검증과 필지 조회가 모두 좌표를 쓴다.
  if (adapters.parcels.live) {
    const geocodeTargets = targets.filter(
      (record) => (record.lat === null || record.lng === null) && Boolean(record.address),
    );
    await mapWithConcurrency(geocodeTargets, 8, async (record) => {
      if (remainingMs() < 22000) return;
      try {
        const point = await adapters.parcels.geocode(record.address);
        if (point) {
          record.lat = point.lat;
          record.lng = point.lng;
          geocoded += 1;
        }
      } catch {
        // 지오코딩 실패 → 필지 조회 불가(수동 확인 대상)
      }
    });
  }

  // 3-2. 지도 POI 검증 — 가볍고 빠르므로(후보당 ~0.3초) 인접 필지 조회보다 먼저 끝낸다.
  //      필지 조회(팜맵)는 1콜 ≈ 1초라 남은 시간을 다 쓰므로, 먼저 하면 POI 검증이 통째로 밀린다.
  const poiStarted = Date.now();
  let poiErrors = 0;
  let poiSkipped = 0;

  const poiByIndex = await mapWithConcurrency(targets, IO_CONCURRENCY, async (record): Promise<PoiSummary> => {
    if (remainingMs() < 8000) {
      poiSkipped += 1;
      return { ...emptyPoiStats(), status: "manual_needed" };
    }
    try {
      const poi = await adapters.poi.verify({
        pnu: ensurePnu(record),
        buildingName: record.buildingName,
        address: record.address,
        jibun: record.jibun,
        legalDongName: record.legalDongName,
        lat: record.lat,
        lng: record.lng,
      });
      if (poi.status === "api_error") poiErrors += 1;
      return poi;
    } catch {
      poiErrors += 1;
      return emptyPoiStats();
    }
  });
  counts.poiVerified = poiByIndex.filter((poi) => poi.status === "verified").length;
  // POI 단계 로그는 인접 필지 조회 뒤에 남기므로, 실제 POI 소요 시간을 따로 잡아 둔다.
  const poiDurationMs = Date.now() - poiStarted;

  // 3-3. 인접 필지 조회 — 팜맵·브이월드 모두 호출당 ~1초라 남은 시간 예산만큼만 동시 4개로 처리하고,
  //      못다한 후보는 "수집 대기(pending)"로 남겨 /api/enrich(인접 농지 채우기)가 이어서 채운다.
  //      스코어링·저장에 쓸 시간(약 6초)은 남긴다.
  const parcelDeadlineMs = 6000;
  const parcelByIndex = await mapWithConcurrency(
    targets,
    PARCEL_CONCURRENCY,
    async (record): Promise<{ farmlands: FarmlandParcel[]; landStatus: DataStatus }> => {
      if (remainingMs() < parcelDeadlineMs) {
        spatialPending += 1;
        return { farmlands: [], landStatus: adapters.parcels.live ? "pending" : "unconfigured" };
      }
      const pnu = ensurePnu(record);
      try {
        const result = await adapters.parcels.findNearby({
          pnu,
          address: record.address,
          jibun: record.jibun,
          legalDongCode: record.legalDongCode,
          legalDongName: record.legalDongName,
          lat: record.lat,
          lng: record.lng,
          radiusM: options.radiusM,
        });
        if (result.status === "api_error") spatialErrors += 1;
        if (result.status === "verified") spatialVerified += 1;
        const adjacent = selectAdjacentFarmlands(result.parcels, pnu, options.radiusM).filter(
          (parcel) => parcel.pnu !== pnu,
        );
        return { farmlands: adjacent, landStatus: result.status };
      } catch {
        spatialErrors += 1;
        return { farmlands: [], landStatus: "api_error" };
      }
    },
  );

  const spatialResults: {
    record: BuildingRecord;
    farmlands: FarmlandParcel[];
    landStatus: DataStatus;
  }[] = targets.map((record, index) => ({
    record,
    farmlands: parcelByIndex[index].farmlands,
    landStatus: parcelByIndex[index].landStatus,
  }));

  counts.withFarmland = spatialResults.filter((r) => r.farmlands.length > 0).length;
  const landStatus: DataStatus = !adapters.parcels.live
    ? "unconfigured"
    : spatialErrors > 0 && spatialVerified === 0 && spatialPending === 0
      ? "api_error"
      : spatialPending > 0
        ? "pending"
        : "verified";

  const landSourceLabel =
    adapters.status.parcels.kind === "farmmap"
      ? "팜맵 판독"
      : adapters.status.parcels.kind === "vworld"
        ? "연속지적도"
        : null;

  addStage(
    "spatial",
    !adapters.parcels.live
      ? "partial"
      : spatialErrors > 0
        ? spatialResults.length > 0
          ? "partial"
          : "error"
        : spatialPending > 0
          ? "partial"
          : "ok",
    !adapters.parcels.live
      ? `인접 농지 미조회 — 인접 농지 소스 미연동 (가짜 필지 생성 없음)`
      : `반경 ${options.radiusM}m 내 전·답·과 필지 매칭 — ${counts.withFarmland}/${spatialResults.length}건에 인접 농지 존재${
          spatialPending > 0 ? ` · ${spatialPending}건은 수집 대기` : ""
        }`,
    spatialResults.reduce((sum, r) => sum + r.farmlands.length, 0),
    spatialStarted,
    [
      `소스: ${adapters.parcels.name}${landSourceLabel ? ` (${landSourceLabel})` : ""}`,
      `자기 필지(동일 PNU) 제외 적용`,
      `지목 필터: 전·답·과 (팜맵 판독 01논→답 · 02밭→전 · 03과수→과 · 04시설 제외)`,
      ...(adapters.parcels.live ? [`지번 좌표 확보 ${geocoded}건 (카카오 주소검색)`] : []),
      ...(spatialPending > 0
        ? [`${spatialPending}건은 함수 시간 예산(60초) 때문에 이번에 조회하지 않았습니다 — /api/enrich(인접 농지 채우기)로 이어서 채웁니다`]
        : []),
      ...(!adapters.parcels.live
        ? ["인접 농지 소스 미연동 — 인접 농지 0점 처리, 화면에 미조회로 표시"]
        : []),
      ...(adapters.parcels.live && spatialErrors > 0 ? [`조회 실패 ${spatialErrors}건 — 수동 확인 필요`] : []),
    ],
  );

  addStage(
    "poi",
    poiErrors > 0 ? "partial" : "ok",
    `지도 실영업 검증 — ${counts.poiVerified}건 확인, ${poiByIndex.filter((poi) => poi.status === "manual_needed").length}건 수동 확인, ${poiErrors}건 오류`,
    poiByIndex.length,
    Date.now() - poiDurationMs,
    [
      `검증 소스: ${
        adapters.status.poi.providers.length > 0 ? adapters.status.poi.providers.join(", ") : adapters.poi.name
      }`,
      ...(poiErrors > 0 ? ["일부 제공자 호출 실패 — 해당 후보는 수동 확인 대상"] : []),
      ...(poiSkipped > 0 ? [`시간 예산 초과로 ${poiSkipped}건은 지도 검증 생략(수동 확인)`] : []),
    ],
  );

  // ── 5. 스코어링 ──────────────────────────────────────────
  const scoreStarted = Date.now();
  const nowISO = nowFn().toISOString();
  const candidates = spatialResults.map((item, index) =>
    buildCandidate({
      record: item.record,
      farmlands: item.farmlands,
      landStatus: item.landStatus,
      landSource: adapters.status.parcels.kind ?? undefined,
      poi: poiByIndex[index] ?? emptyPoiStats(),
      runId,
      nowISO,
    }),
  );
  // 정렬: 실영업 검증 + 차량유입 높은 업종 → 검증 일반 업종 → 수동 확인 (lib/priority.ts)
  candidates.sort(compareCandidatePriority);
  counts.scored = candidates.length;

  const highCount = candidates.filter((c) => c.score.grade === "high").length;
  const mediumCount = candidates.filter((c) => c.score.grade === "medium").length;
  addStage(
    "score",
    candidates.length > 0 ? "ok" : "partial",
    `후보 ${candidates.length}건 스코어링 — 우선 확인 ${highCount}건 / 검토 ${mediumCount}건`,
    candidates.length,
    scoreStarted,
    [
      "가중치: 지도 매칭 20 · 연면적 밀도 20 · 인접 필지 25 · 전 포함 20 · 대지 여유(건폐율) 15 = 100점",
      "대지 여유: 대지 − 건축면적 = 여유면적 → 약 N대(30㎡/대), 건폐율이 높을수록 가점",
      "정렬: 검증+차량유입 높은 업종 → 검증 일반 업종 → 수동 확인(차량유입 높음 +20 · 보통 +8)",
    ],
  );

  // ── 6. UPSERT 저장 ───────────────────────────────────────
  const storeStarted = Date.now();
  let activeStore = store;
  let storeNote = "";
  let storeFailed = false;

  try {
    const result = await activeStore.upsert(candidates);
    counts.inserted = result.inserted;
    counts.updated = result.updated;
    storeNote = `신규 ${result.inserted}건 · 갱신 ${result.updated}건`;
  } catch (error) {
    const fallback = new LocalJsonStore();
    try {
      const result = await fallback.upsert(candidates);
      counts.inserted = result.inserted;
      counts.updated = result.updated;
      activeStore = fallback;
      warnings.push(
        `${store.name} 저장 실패 → 로컬 JSON으로 대체했습니다: ${
          error instanceof Error ? error.message : "알 수 없는 오류"
        }`,
      );
      storeNote = `(대체 저장소) 신규 ${result.inserted}건 · 갱신 ${result.updated}건`;
    } catch (fallbackError) {
      storeFailed = true;
      warnings.push(`저장 실패: ${fallbackError instanceof Error ? fallbackError.message : "알 수 없는 오류"}`);
      storeNote = "저장 실패";
    }
  }

  addStage(
    "store",
    storeFailed ? "error" : "ok",
    `${activeStore.name} UPSERT — ${storeNote}`,
    counts.inserted + counts.updated,
    storeStarted,
    ["키: PNU(없으면 시군구-원천ID) — 동일 후보는 갱신되며 최초 수집 시각과 누적 횟수를 유지"],
  );

  // ── 7. 시군구 캐시 기록 (성공/실패) ──────────────────────
  const runSucceeded = !collectError && !storeFailed && (adapters.buildings.live || adapters.usingMock);
  for (const decision of outcome.executed) {
    const regionCode = decision.sigunguCd;
    const candidateCount = candidates.filter((candidate) => candidate.sigunguCode === regionCode).length;
    try {
      if (runSucceeded) {
        const record = await sync.complete({
          sigunguCd: regionCode,
          regionName: decision.regionName,
          runId,
          now: startedAtDate,
          candidateCount,
          dongs: dongCache[regionCode]?.dongs,
          dongSource: dongCache[regionCode]?.source,
          sourceKey: landSourceKey,
        });
        executedViews.push({
          sigunguCd: regionCode,
          regionName: decision.regionName,
          lastSyncedAt: record.lastSyncedAt,
          nextAllowedAt: record.nextAllowedAt,
          candidateCount,
          reason: "executed",
          message: `이번 실행에서 수집 완료 (후보 ${candidateCount}건)`,
        });
      } else {
        const reason = collectError ?? (storeFailed ? "저장 실패" : "건축인허가 미연동");
        const record = await sync.fail({
          sigunguCd: regionCode,
          regionName: decision.regionName,
          runId,
          now: startedAtDate,
          error: reason,
        });
        skippedViews.push({
          sigunguCd: regionCode,
          regionName: decision.regionName,
          lastSyncedAt: record.lastSyncedAt,
          nextAllowedAt: record.nextAllowedAt,
          candidateCount: record.candidateCount,
          reason: "error",
          message: `수집 실패 — ${reason}`,
        });
        warnings.push(`${decision.regionName}: 수집 실패로 캐시를 갱신하지 않았습니다 — ${reason}`);
      }
    } catch (error) {
      warnings.push(
        `${decision.regionName}: 시군구 캐시 기록 실패 — ${
          error instanceof Error ? error.message : "알 수 없는 오류"
        }`,
      );
    }
  }

  if (!adapters.parcels.live) {
    warnings.push(
      "인접 농지 소스 미연동 — 인접 농지는 조회하지 않았고 가짜 필지도 만들지 않았습니다. 지도 검증·건축인허가는 실데이터입니다.",
    );
  }

  const finishedAtDate = nowFn();
  const dataStatuses: DataStatus[] = [...permits.map((p) => p.sourceStatus), ...poiByIndex.map((poi) => poi.status)];

  return {
    ...baseSummary(),
    runId,
    startedAt: startedAtDate.toISOString(),
    finishedAt: finishedAtDate.toISOString(),
    durationMs: finishedAtDate.getTime() - startedAtDate.getTime(),
    options,
    range,
    dataMode: pickDataMode(dataStatuses, adapters),
    landStatus,
    cachedRegions: cachedViews,
    executedRegions: executedViews,
    skippedRegions: skippedViews,
    nextSyncAt: earliestNextSync([...cachedViews, ...executedViews]),
    stages,
    counts,
    warnings,
    candidates,
  };
}

export function currentRunStamp(): string {
  return formatISODate(new Date());
}
