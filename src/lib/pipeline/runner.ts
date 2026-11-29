import type {
  Candidate,
  DataStatus,
  FarmlandParcel,
  PipelineOptions,
  RunSummary,
  StageLog,
} from "../types";
import { normalizeOptions } from "../config/options";
import { NO_BUILDING_NAME } from "../constants";
import { resolveDateRange, isWithinRange, formatISODate } from "../date-range";
import { createAdapters, type AdapterBundle, type AdapterEnv } from "../adapters";
import type { CollectContext } from "../adapters/types";
import { filterSmallFacilities, m2ToPyeong, normalizeJimok, selectAdjacentFarmlands } from "../filter";
import { ensurePnu } from "../pnu";
import { scoreCandidate } from "../scoring";
import { createStore } from "../store";
import { LocalJsonStore } from "../store/local";
import { findRegion } from "../config/regions";
import { mapWithConcurrency } from "../async";
import type { BuildingRecord, PoiSummary } from "../types";

const MAX_CANDIDATES_PER_RUN = 150;
/** 실행당 건축물대장 상세 조회 상한 (호출 한도 보호) */
const MAX_REGISTER_CHECKS = 40;
/** 외부 호출 동시 실행 수 (공공데이터·지도 API 모두 6 이하로 유지) */
const IO_CONCURRENCY = 6;
/**
 * 함수 전체 시간 예산. Vercel Hobby는 함수 실행이 최대 60초이므로,
 * 예산을 넘기면 남은 상세 검증을 건너뛰고 수집·저장된 결과로 정상 응답한다(504 방지).
 */
const DEFAULT_TIME_BUDGET_MS = 50000;

export interface RunDeps {
  adapters?: AdapterBundle;
  store?: ReturnType<typeof createStore>;
  now?: () => Date;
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

function farmlandStatsOf(parcels: FarmlandParcel[]) {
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

function buildCandidate(params: {
  record: BuildingRecord;
  farmlands: FarmlandParcel[];
  poi: PoiSummary;
  runId: string;
  nowISO: string;
}): Candidate {
  const { record, farmlands, poi, runId, nowISO } = params;
  const sigunguName = findRegion(record.sigunguCode)?.name ?? "";
  const pnu = ensurePnu(record);
  const id = pnu ?? `rec-${record.sigunguCode || "00000"}-${record.sourceId}`;
  const platAreaPyeong = m2ToPyeong(record.platAreaM2);
  const farmlandStats = farmlandStatsOf(farmlands);
  const score = scoreCandidate({
    poi,
    platAreaM2: record.platAreaM2,
    totalFloorAreaM2: record.totalFloorAreaM2,
    farmlands,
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
    farmlands,
    farmlandStats,
    score,
    sourceStatus: record.sourceStatus,
    firstSeenAt: nowISO,
    lastSeenAt: nowISO,
    seenCount: 1,
    lastRunId: runId,
  };
}

function pickDataMode(statuses: DataStatus[]): RunSummary["dataMode"] {
  if (statuses.length === 0) return "mock";
  const hasMock = statuses.includes("mock");
  const hasLive = statuses.some((s) => s !== "mock");
  if (hasMock && hasLive) return "mixed";
  return hasMock ? "mock" : "live";
}

/**
 * 파이프라인 실행: 수집 → 필터 → 공간 매칭 → POI 검증 → 스코어링 → UPSERT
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

  const env: AdapterEnv = {
    dataGoKrKey: process.env.DATA_GO_KR_API_KEY,
    vworldKey: process.env.VWORLD_API_KEY,
    vworldDomain: process.env.VWORLD_DOMAIN,
    naverClientId: process.env.NAVER_CLIENT_ID,
    naverClientSecret: process.env.NAVER_CLIENT_SECRET,
    naverHubClientId: process.env.NAVER_API_HUB_CLIENT_ID,
    naverHubClientSecret: process.env.NAVER_API_HUB_CLIENT_SECRET,
    kakaoRestKey: process.env.KAKAO_REST_API_KEY,
    googleMapsKey: process.env.GOOGLE_MAPS_API_KEY,
    forceMock: options.forceMock,
  };

  const adapters = deps.adapters ?? createAdapters(env);
  const store = deps.store ?? createStore();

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
    startedMs: number,
    details: string[] = [],
  ) => {
    stages.push({
      stage,
      status,
      message,
      count,
      durationMs: Date.now() - startedMs,
      at: nowFn().toISOString(),
      details,
    });
  };

  // 설정에 없는 시군구 코드도 코드 그대로 조회할 수 있게 최소 Region으로 보완한다.
  const context: CollectContext = {
    regions: options.regionCodes.map(
      (code) =>
        findRegion(code) ?? {
          code,
          name: code,
          sido: "",
          sigunguCd: code,
          active: true,
        },
    ),
    range,
    forceMock: options.forceMock,
    log: (message) => warnings.push(message),
  };

  const targetRegions = options.regionCodes;

  // ── 1. 수집 ───────────────────────────────────────────────
  let permits: BuildingRecord[] = [];
  let collectStarted = Date.now();
  try {
    const collected = await adapters.buildings.fetchPermits(context);
    permits = collected.records;
    counts.collected = permits.length;
    addStage(
      "collect",
      collected.status === "api_error"
        ? collected.records.length > 0
          ? "partial"
          : "error"
        : collected.records.length > 0
          ? "ok"
          : "partial",
      collected.message,
      permits.length,
      collectStarted,
      [
        `소스: ${collected.message.includes("목업") ? "목업" : adapters.buildings.name}`,
        `기간: ${range.from} ~ ${range.to}`,
        `지역: ${context.regions.map((r) => (r.sido ? `${r.sido} ${r.name}` : r.name)).join(", ") || targetRegions.join(", ")}`,
        ...(collected.details ?? []),
      ],
    );
  } catch (error) {
    addStage("collect", "error", error instanceof Error ? error.message : "수집 실패", 0, collectStarted);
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

  // ── 3. 공간 매칭 ──────────────────────────────────────────
  const spatialStarted = Date.now();
  const spatialResults: { record: BuildingRecord; farmlands: FarmlandParcel[] }[] = [];
  let spatialErrors = 0;

  for (const record of targets) {
    const pnu = ensurePnu(record);
    let lat = record.lat;
    let lng = record.lng;

    // 목업 지오코더의 좌표를 실제 지도 검색에 쓰면 엉뚱한 500m 반경으로 조회하게 된다.
    // 좌표는 실제 지오코딩(VWorld)이 가능할 때만 채운다.
    if ((lat === null || lng === null) && record.address && adapters.parcels.live) {
      try {
        const point = await adapters.parcels.geocode(record.address);
        if (point) {
          lat = point.lat;
          lng = point.lng;
        }
      } catch {
        // 지오코딩 실패 → 수동 확인 대상
      }
    }
    record.lat = lat;
    record.lng = lng;

    try {
      const result = await adapters.parcels.findNearby({
        pnu,
        address: record.address,
        jibun: record.jibun,
        legalDongCode: record.legalDongCode,
        legalDongName: record.legalDongName,
        lat,
        lng,
        radiusM: options.radiusM,
      });
      if (result.status === "api_error") spatialErrors += 1;

      const adjacent = selectAdjacentFarmlands(
        result.parcels,
        pnu,
        options.radiusM,
      ).filter((parcel) => parcel.pnu !== pnu);

      spatialResults.push({ record, farmlands: adjacent });
    } catch {
      spatialErrors += 1;
      spatialResults.push({ record, farmlands: [] });
    }
  }

  counts.withFarmland = spatialResults.filter((r) => r.farmlands.length > 0).length;  addStage(
    "spatial",
    !adapters.parcels.live
      ? "partial"
      : spatialErrors > 0
        ? spatialResults.length > 0
          ? "partial"
          : "error"
        : "ok",
    `반경 ${options.radiusM}m 내 전·답·과 필지 매칭 — ${counts.withFarmland}/${spatialResults.length}건에 인접 농지 존재`,
    spatialResults.reduce((sum, r) => sum + r.farmlands.length, 0),
    spatialStarted,
    [
      `자기 필지(동일 PNU) 제외 적용`,
      `지목 필터: 전·답·과`,
      ...(!adapters.parcels.live
        ? ["VWORLD_API_KEY 미설정 — 목업 필지로 매칭한 참고값(현장 확인 필요)"]
        : []),
      ...(spatialErrors > 0 ? [`조회 실패 ${spatialErrors}건 — 수동 확인 필요`] : []),
    ],
  );

  // ── 4. POI 검증 ──────────────────────────────────────────
  const poiStarted = Date.now();
  let poiErrors = 0;
  let poiSkipped = 0;

  const poiResults = await mapWithConcurrency(
    spatialResults,
    IO_CONCURRENCY,
    async (item): Promise<{ record: BuildingRecord; farmlands: FarmlandParcel[]; poi: PoiSummary }> => {
      // 가장 오래 걸리는 단계이므로 남은 시간이 없으면 수동 확인으로 남긴다(응답 유실 방지).
      if (remainingMs() < 5000) {
        poiSkipped += 1;
        return { ...item, poi: { ...emptyPoiStats(), status: "manual_needed" } };
      }
      try {
        const poi = await adapters.poi.verify({
          pnu: ensurePnu(item.record),
          buildingName: item.record.buildingName,
          address: item.record.address,
          jibun: item.record.jibun,
          legalDongName: item.record.legalDongName,
          lat: item.record.lat,
          lng: item.record.lng,
        });
        if (poi.status === "api_error") poiErrors += 1;
        return { ...item, poi };
      } catch {
        poiErrors += 1;
        return { ...item, poi: emptyPoiStats() };
      }
    },
  );

  counts.poiVerified = poiResults.filter((r) => r.poi.status === "verified").length;
  addStage(
    "poi",
    poiErrors > 0 ? "partial" : "ok",
    `지도 실영업 검증 — ${counts.poiVerified}건 확인, ${poiResults.filter((r) => r.poi.status === "manual_needed").length}건 수동 확인, ${poiErrors}건 오류`,
    poiResults.length,
    poiStarted,
    [
      `검증 소스: ${adapters.status.poi.providers.length > 0 ? adapters.status.poi.providers.join(", ") : "목업"}`,
      ...(poiErrors > 0 ? ["일부 제공자 호출 실패 — 해당 후보는 수동 확인 대상"] : []),
      ...(poiSkipped > 0 ? [`시간 예산 초과로 ${poiSkipped}건은 지도 검증 생략(수동 확인)`] : []),
    ],
  );

  // ── 5. 스코어링 ──────────────────────────────────────────
  const scoreStarted = Date.now();
  const nowISO = nowFn().toISOString();
  const candidates = poiResults.map((item) =>
    buildCandidate({
      record: item.record,
      farmlands: item.farmlands,
      poi: item.poi,
      runId,
      nowISO,
    }),
  );
  candidates.sort((a, b) => b.score.score - a.score.score);
  counts.scored = candidates.length;

  const highCount = candidates.filter((c) => c.score.grade === "high").length;
  const mediumCount = candidates.filter((c) => c.score.grade === "medium").length;
  addStage(
    "score",
    candidates.length > 0 ? "ok" : "partial",
    `후보 ${candidates.length}건 스코어링 — 우선 확인 ${highCount}건 / 검토 ${mediumCount}건`,
    candidates.length,
    scoreStarted,
    ["가중치: 지도 매칭 30 · 밀도 25 · 인접 필지 25 · 전 포함 20"],
  );

  // ── 6. UPSERT 저장 ───────────────────────────────────────
  const storeStarted = Date.now();
  let activeStore = store;
  let storeNote = "";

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
      warnings.push(
        `저장 실패: ${fallbackError instanceof Error ? fallbackError.message : "알 수 없는 오류"}`,
      );
      storeNote = "저장 실패";
    }
  }

  addStage(
    "store",
    storeNote.startsWith("저장 실패") ? "error" : "ok",
    `${activeStore.name} UPSERT — ${storeNote}`,
    counts.inserted + counts.updated,
    storeStarted,
    ["키: PNU(없으면 시군구-원천ID) — 동일 후보는 갱신되며 최초 수집 시각과 누적 횟수를 유지"],
  );

  const finishedAtDate = nowFn();
  const dataStatuses: DataStatus[] = [
    ...permits.map((p) => p.sourceStatus),
    ...poiResults.map((r) => r.poi.status),
  ];

  return {
    runId,
    startedAt: startedAtDate.toISOString(),
    finishedAt: finishedAtDate.toISOString(),
    durationMs: finishedAtDate.getTime() - startedAtDate.getTime(),
    options,
    range,
    dataMode: options.forceMock ? "mock" : pickDataMode(dataStatuses),
    stages,
    counts,
    warnings,
    candidates,
  };
}

export function currentRunStamp(): string {
  return formatISODate(new Date());
}
