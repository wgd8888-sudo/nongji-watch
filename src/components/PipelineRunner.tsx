"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DataMode, PipelineOptions, Region, RegionSyncView, RunSummary } from "@/lib/types";
import { Badge } from "./Badge";
import { Spinner } from "./ui";
import { STAGE_LABEL } from "@/lib/constants";
import { todayISO } from "@/lib/config/options";
import { formatDateTime } from "@/lib/format";
import { NearbyRegionPicker } from "./NearbyRegionPicker";
import { Progress } from "./ui";
import { cacheWindowOf, collectionOverview, formatDuration } from "@/lib/sync-status";
import {
  AUTO_ENRICH_MAX_ROUNDS,
  MANUAL_ENRICH_MAX_ROUNDS,
  shouldAutoEnrich,
  shouldContinueEnrich,
} from "@/lib/enrich-auto";

interface EnvItem {
  key: string;
  label: string;
  group: "수집" | "지도" | "저장";
  configured: boolean;
  required: boolean;
  note: string;
}

interface ConfigResponse {
  dataMode: DataMode;
  landStatus: "live" | "unconfigured";
  parcelSource?: { kind: "vworld" | "farmmap" | null; name: string; label: string; live: boolean; geocode: boolean };
  store: { kind: string; name: string; detail: string; configured: boolean };
  regionSync: { name: string; detail: string; ttlHours: number };
  env: EnvItem[];
  regions: Region[];
  defaults: {
    months: number;
    radiusM: number;
    minPlatAreaM2: number;
    maxPlatAreaM2: number;
  };
}

const stageStatusStyle = {
  ok: { dot: "bg-emerald-400", text: "text-emerald-300", label: "완료" },
  partial: { dot: "bg-amber-400", text: "text-amber-300", label: "일부 실패" },
  error: { dot: "bg-rose-400", text: "text-rose-300", label: "실패" },
  skipped: { dot: "bg-slate-500", text: "text-slate-400", label: "건너뜀" },
} as const;

interface RegionSyncStatusResponse {
  ok: boolean;
  now?: string;
  ttlHours: number;
  lockMinutes: number;
  store?: string;
  nextSyncAt: string | null;
  regions: RegionSyncView[];
  /** 인접 농지를 아직 채우지 못한 후보 수 */
  pendingFarmland?: number;
  parcelSource?: { kind: "vworld" | "farmmap" | null; name: string; label: string };
}

interface EnrichResponse {
  ok: boolean;
  processed?: number;
  remaining?: number;
  withFarmland?: number;
  parcels?: number;
  failures?: number;
  error?: string;
  messages?: string[];
}

/**
 * 인접 농지 이어 채우기 안전장치 — 라운드마다 함수 1회(최대 60초)를 쓴다.
 * 자동 실행은 파이프라인을 직접 실행했을 때만 시작하고, 라운드 수를 낮게 잡아 과도한 호출을 막는다.
 */
const dataModeLabel: Record<string, string> = {
  live: "실데이터",
  mixed: "일부 실데이터",
  unconfigured: "실데이터 미연동",
  mock: "목업(테스트)",
};

const syncReasonStyle: Record<RegionSyncView["reason"], { dot: string; text: string; label: string }> = {
  executed: { dot: "bg-emerald-400", text: "text-emerald-300", label: "이번 실행에서 수집" },
  cached: { dot: "bg-sky-400", text: "text-sky-300", label: "24시간 캐시 — API 미호출" },
  running: { dot: "bg-amber-400", text: "text-amber-300", label: "다른 실행 진행 중" },
  cooldown: { dot: "bg-amber-400", text: "text-amber-300", label: "실패 후 재시도 대기" },
  error: { dot: "bg-rose-400", text: "text-rose-300", label: "수집 실패" },
};

export function PipelineRunner() {
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [baseDate, setBaseDate] = useState(todayISO());
  const [months, setMonths] = useState(18);
  const [minPyeong, setMinPyeong] = useState(30);
  const [maxPyeong, setMaxPyeong] = useState(200);
  const [radiusM, setRadiusM] = useState(30);
  const [regionCodes, setRegionCodes] = useState<string[]>([]);
  /** 설정 목록 밖에서 위치·인근으로 고른 지역 (칩 표시용) */
  const [extraRegions, setExtraRegions] = useState<{ code: string; name: string; sido?: string }[]>([]);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<RegionSyncStatusResponse | null>(null);
  /** 인접 농지 보강(팜맵) 진행 상태 */
  const [enriching, setEnriching] = useState(false);
  const [enrichNote, setEnrichNote] = useState<string | null>(null);
  const [enrichError, setEnrichError] = useState<string | null>(null);
  const [enrichRound, setEnrichRound] = useState(0);
  /** 캐시 남은 시간·경과 시간 계산용 현재 시각 (실행 중에는 1초마다) */
  const [nowMs, setNowMs] = useState(() => Date.now());
  /** 이번 실행 시작 시각 (진행 경과 표시) */
  const [runStartedAt, setRunStartedAt] = useState<number | null>(null);
  /** 같은 탭에서 채우기 요청이 겹치지 않게 막는 잠금 (자동·수동 공용) */
  const enrichRunningRef = useRef(false);
  const enrichStopRef = useRef(false);

  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), running ? 1000 : 30000);
    return () => clearInterval(id);
  }, [running]);

  const loadSyncStatus = useCallback(async (): Promise<RegionSyncStatusResponse | null> => {
    try {
      const response = await fetch("/api/pipeline", { cache: "no-store" });
      const data = (await response.json()) as RegionSyncStatusResponse;
      setSyncStatus(data);
      return data;
    } catch {
      // 캐시 상태는 보조 정보이므로 실패해도 실행을 막지 않는다.
      return null;
    }
  }, []);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((data: ConfigResponse) => {
        setConfig(data);
        const active = data.regions.filter((r) => r.active).map((r) => r.code);
        setRegionCodes(active.length > 0 ? active : data.regions.map((r) => r.code));
        setMonths(data.defaults.months);
        setRadiusM(data.defaults.radiusM);
        setMinPyeong(Math.round(data.defaults.minPlatAreaM2 / 3.305785));
        setMaxPyeong(Math.round(data.defaults.maxPlatAreaM2 / 3.305785));
      })
      .catch(() => undefined);
    void loadSyncStatus();
  }, [loadSyncStatus]);

  /**
   * 인접 농지 채우기 — 60초 함수 안에서 배치로 처리하고, 남은 후보가 있으면 이어서 반복 호출한다.
   * (팜맵은 응답이 1콜 ~1초라 73건을 한 번에 채울 수 없다)
   * origin: "auto" 면 파이프라인 실행 직후 자동으로 이어 채우는 모드(라운드 상한이 더 낮다).
   * 사용자가 '중지'를 누르면 진행 중인 차수가 끝난 뒤 멈춘다.
   */
  const runEnrich = useCallback(
    async (options: { origin?: "auto" | "manual"; regionCodes?: string[] } = {}) => {
      if (enrichRunningRef.current) return;
      const origin = options.origin ?? "manual";
      const maxRounds = origin === "auto" ? AUTO_ENRICH_MAX_ROUNDS : MANUAL_ENRICH_MAX_ROUNDS;
      enrichRunningRef.current = true;
      enrichStopRef.current = false;
      setEnriching(true);
      setEnrichError(null);
      setEnrichRound(0);
      setEnrichNote(
        origin === "auto" ? "파이프라인 실행으로 남은 수집 대기 후보를 자동으로 이어서 채웁니다…" : null,
      );
      let total = 0;
      try {
        for (let round = 1; round <= maxRounds; round += 1) {
          if (enrichStopRef.current) break;
          const response = await fetch("/api/enrich", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ regionCodes: options.regionCodes ?? [], radiusM, budgetMs: 45000 }),
          });
          const data = (await response.json()) as EnrichResponse;
          if (!response.ok || !data.ok) throw new Error(data.error ?? "인접 농지 채우기 실패");
          setEnrichRound(round);
          total += data.processed ?? 0;
          setEnrichNote(
            `${origin === "auto" ? "자동 이어 채우기 · " : ""}${round}차 · 이번 ${data.processed ?? 0}건 · 누적 ${total}건 · 남음 ${data.remaining ?? 0}건` +
              ` (인접 농지 ${data.withFarmland ?? 0}건 · 필지 ${data.parcels ?? 0}개${
                (data.failures ?? 0) > 0 ? ` · 실패 ${data.failures}건 — 다음 차수에서 다시 시도` : ""
              })`,
          );
          const status = await loadSyncStatus();
          if (
            !shouldContinueEnrich({
              remaining: data.remaining,
              processed: data.processed,
              pendingAfter: status?.pendingFarmland ?? null,
              round,
              maxRounds,
              stopped: enrichStopRef.current,
            })
          ) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
      } catch (err) {
        setEnrichError(err instanceof Error ? err.message : "인접 농지 채우기 실패");
      } finally {
        enrichRunningRef.current = false;
        setEnriching(false);
        if (enrichStopRef.current) {
          setEnrichNote((prev) => `${prev ? `${prev} — ` : ""}사용자가 중지했습니다`);
        }
      }
    },
    [radiusM, loadSyncStatus],
  );

  const run = useCallback(async (regionOverride?: string[]) => {
    setRunning(true);
    setRunStartedAt(Date.now());
    setError(null);
    const targetRegions = regionOverride && regionOverride.length > 0 ? regionOverride : regionCodes;
    try {
      const payload: Partial<PipelineOptions> = {
        baseDate,
        months,
        minPlatAreaM2: Math.round(minPyeong * 3.305785),
        maxPlatAreaM2: Math.round(maxPyeong * 3.305785),
        radiusM,
        regionCodes: targetRegions,
      };
      const response = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as { ok: boolean; summary?: RunSummary; error?: string };
      if (!response.ok || !data.ok || !data.summary) throw new Error(data.error ?? "실행 실패");
      const summary = data.summary;
      setSummary(summary);
      const refreshed = await fetch("/api/config").then((r) => r.json());
      setConfig(refreshed);
      const status = await loadSyncStatus();
      // 파이프라인을 직접 실행해 새로 수집한 뒤 수집 대기 건이 남았으면, 버튼을 따로 누르지 않아도 이어서 채운다.
      // (캐시로 건너뛴 실행은 새 후보가 없으므로 자동 호출하지 않는다 — 불필요한 외부 호출 방지)
      if (
        shouldAutoEnrich({
          executedRegionCount: summary.executedRegions.length,
          pendingFarmland: status?.pendingFarmland,
        })
      ) {
        void runEnrich({ origin: "auto" });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "실행 실패");
    } finally {
      setRunning(false);
      setRunStartedAt(null);
    }
  }, [baseDate, months, minPyeong, maxPyeong, radiusM, regionCodes, loadSyncStatus, runEnrich]);

  // 설정 목록(진천·음성)과 위치로 고른 지역을 한 줄의 칩으로 합친다.
  const regionChipList: { code: string; name: string; sido?: string }[] = [
    ...(config?.regions ?? []).map((region) => ({ code: region.code, name: region.name, sido: region.sido })),
  ];
  for (const extra of extraRegions) {
    if (!regionChipList.some((region) => region.code === extra.code)) regionChipList.push(extra);
  }

  const toggleRegion = (code: string) => {
    setRegionCodes((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  };

  const envGroups: EnvItem["group"][] = ["수집", "지도", "저장"];

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">파이프라인</h1>
          {config ? (
            <Badge
              tone={config.dataMode === "live" ? "ok" : config.dataMode === "mock" ? "mock" : "warn"}
            >
              {dataModeLabel[config.dataMode] ?? config.dataMode}
            </Badge>
          ) : null}
          {config?.parcelSource?.kind ? (
            <Badge tone="ok">
              인접 농지 {config.parcelSource.kind === "farmmap" ? "팜맵 판독" : "연속지적도"}
            </Badge>
          ) : (
            <Badge tone="warn">인접 농지 미연동(미조회)</Badge>
          )}
          {(syncStatus?.pendingFarmland ?? 0) > 0 ? (
            <Badge tone="warn">인접 농지 수집 대기 {syncStatus?.pendingFarmland}건</Badge>
          ) : null}
        </div>
        <p className="mt-1 text-[13px] text-ink-dim">
          수집 → 소규모 근린생활시설 필터 → 인접 농지 공간 매칭 → 지도 POI 검증 → 스코어링 → UPSERT 저장을 한 번에 실행합니다.
        </p>
      </div>

      <div className="grid gap-5 xl:grid-cols-[400px_1fr]">
        <div className="space-y-5">
          <section className="panel px-4 py-4">
            <h2 className="text-[13px] font-semibold text-ink">실행 조건</h2>
            <div className="mt-3 space-y-3">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-ink-faint">기준일 (최근 N개월 역산)</span>
                <input
                  type="date"
                  value={baseDate}
                  onChange={(event) => setBaseDate(event.target.value)}
                  className="rounded-lg border border-line bg-canvas/60 px-3 py-2 text-[12px] text-ink outline-none focus:border-emerald-500/40"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-ink-faint">조회 기간(개월)</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={months}
                    onChange={(event) => setMonths(Number(event.target.value) || 18)}
                    className="mono rounded-lg border border-line bg-canvas/60 px-3 py-2 text-[12px] text-ink outline-none focus:border-emerald-500/40"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-ink-faint">인접 반경(m)</span>
                  <select
                    value={radiusM}
                    onChange={(event) => setRadiusM(Number(event.target.value))}
                    className="rounded-lg border border-line bg-canvas/60 px-3 py-2 text-[12px] text-ink outline-none focus:border-emerald-500/40"
                  >
                    <option value={25}>25</option>
                    <option value={30}>30</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-ink-faint">대지 하한(평)</span>
                  <input
                    type="number"
                    min={1}
                    value={minPyeong}
                    onChange={(event) => setMinPyeong(Number(event.target.value) || 0)}
                    className="mono rounded-lg border border-line bg-canvas/60 px-3 py-2 text-[12px] text-ink outline-none focus:border-emerald-500/40"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-ink-faint">대지 상한(평)</span>
                  <input
                    type="number"
                    min={1}
                    value={maxPyeong}
                    onChange={(event) => setMaxPyeong(Number(event.target.value) || 0)}
                    className="mono rounded-lg border border-line bg-canvas/60 px-3 py-2 text-[12px] text-ink outline-none focus:border-emerald-500/40"
                  />
                </label>
              </div>

              <div>
                <span className="text-[11px] text-ink-faint">대상 지역</span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {regionChipList.map((region) => (
                    <button
                      key={region.code}
                      type="button"
                      onClick={() => toggleRegion(region.code)}
                      className={`rounded-md border px-2.5 py-1 text-[11.5px] ${
                        regionCodes.includes(region.code)
                          ? "border-sky-500/40 bg-sky-500/10 text-sky-300"
                          : "border-line text-ink-faint hover:text-ink-dim"
                      }`}
                    >
                      {region.sido ? `${region.sido} ` : ""}
                      {region.name}
                      <span className="mono ml-1 text-[10px] opacity-60">{region.code}</span>
                    </button>
                  ))}
                </div>
                <div className="mt-2">
                  <NearbyRegionPicker
                    compact
                    selected={regionCodes}
                    onChange={setRegionCodes}
                    defaultRegions={config?.regions.map((region) => ({
                      code: region.code,
                      name: region.name,
                      sido: region.sido,
                    }))}
                    onRegionsKnown={(list) =>
                      setExtraRegions((prev) => {
                        const next = [...prev];
                        for (const item of list) {
                          if (item.code && !next.some((r) => r.code === item.code)) next.push(item);
                        }
                        return next;
                      })
                    }
                  />
                </div>
              </div>

              <p className="rounded-lg border border-line-soft bg-canvas/40 px-3 py-2 text-[10.5px] leading-relaxed text-ink-faint">
                같은 시군구는 <b className="text-ink-dim">{syncStatus?.ttlHours ?? 24}시간에 한 번</b>만 외부 API를
                조회합니다. 캐시 기간 안에는 API를 호출하지 않고 기존 실데이터를 보여줍니다.
              </p>

              <button
                type="button"
                onClick={() => void run()}
                disabled={running || regionCodes.length === 0}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-[13px] font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-60"
              >
                {running ? <Spinner /> : "▶"} {running ? "파이프라인 실행 중…" : "파이프라인 실행"}
              </button>
              {running && runStartedAt ? (
                <p className="text-[10.5px] text-ink-faint">
                  경과 {formatDuration(nowMs - runStartedAt)} · 보통 20~50초 안에 끝나는 단계별 로그가 아래에 쌓입니다
                  (함수 제한 60초).
                </p>
              ) : null}
              {error ? <p className="text-[11.5px] text-rose-300">{error}</p> : null}
            </div>
          </section>

          <section className="panel px-4 py-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold text-ink">시군구 수집 캐시</h2>
              <button
                type="button"
                onClick={() => void loadSyncStatus()}
                className="rounded-lg border border-line px-2 py-1 text-[10.5px] text-ink-dim hover:bg-white/5 hover:text-ink"
              >
                새로고침
              </button>
            </div>
            <p className="mt-1 text-[10.5px] text-ink-faint">
              Firestore 실행 이력 · 시군구당 {syncStatus?.ttlHours ?? 24}시간 1회 수집
            </p>
            {syncStatus && syncStatus.regions.length > 0 ? (
              <>
                {(() => {
                  const overview = collectionOverview(
                    syncStatus.regions,
                    nowMs,
                    (syncStatus.ttlHours ?? 24) * 60 * 60 * 1000,
                    (syncStatus.lockMinutes ?? 3) * 60 * 1000,
                  );
                  return (
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] text-ink-faint">
                      <span className="rounded border border-line px-1.5 py-0.5 text-ink-dim">
                        수집 가능 {overview.runnable}
                      </span>
                      <span className="rounded border border-line px-1.5 py-0.5">
                        캐시 {overview.cached}
                      </span>
                      {overview.blocked > 0 ? (
                        <span className="rounded border border-amber-500/30 px-1.5 py-0.5 text-amber-300/80">
                          대기·진행 {overview.blocked}
                        </span>
                      ) : null}
                      {overview.failed > 0 ? (
                        <span className="rounded border border-rose-500/30 px-1.5 py-0.5 text-rose-300/80">
                          실패 {overview.failed}
                        </span>
                      ) : null}
                      {overview.nextText ? <span>가장 이른 갱신까지 {overview.nextText}</span> : null}
                    </div>
                  );
                })()}
                <div className="mt-3 space-y-2">
                  {syncStatus.regions.map((region) => {
                    const window = cacheWindowOf({
                      view: region,
                      nowMs,
                      ttlMs: (syncStatus.ttlHours ?? 24) * 60 * 60 * 1000,
                      lockMs: (syncStatus.lockMinutes ?? 3) * 60 * 1000,
                    });
                    const style = syncReasonStyle[region.reason] ?? syncReasonStyle.cached;
                    return (
                      <div key={region.sigunguCd} className="rounded-lg border border-line-soft bg-canvas/40 px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11.5px] font-medium text-ink">
                            {region.regionName}
                            <span className="mono ml-1.5 text-[10px] text-ink-faint">{region.sigunguCd}</span>
                          </span>
                          <span className={`inline-flex items-center gap-1.5 text-[10px] ${style.text}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
                            {window.label}
                          </span>
                        </div>
                        {(window.state === "fresh" || window.state === "expiring") && (
                          <div className="mt-1.5">
                            <Progress value={Math.round(window.progress * 100)} max={100} color="#38bdf8" />
                            <div className="mt-1 flex justify-between text-[10px] text-ink-faint">
                              <span>캐시 {Math.round(window.progress * 100)}% 경과</span>
                              <span>갱신까지 {window.remainingText}</span>
                            </div>
                          </div>
                        )}
                        <div className="mono mt-1 text-[10px] text-ink-faint">
                          최근 수집 {region.lastSyncedAt ? formatDateTime(region.lastSyncedAt) : "-"} · 다음 갱신{" "}
                          {region.nextAllowedAt ? formatDateTime(region.nextAllowedAt) : "-"} · 후보 {region.candidateCount}건
                        </div>
                        <p className="mt-1 text-[10px] leading-relaxed text-ink-faint">{window.note}</p>
                        {window.runnable ? (
                          <button
                            type="button"
                            onClick={() => void run([region.sigunguCd])}
                            disabled={running}
                            className="mt-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                          >
                            지금 {region.regionName}만 수집
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="mt-3 text-[11px] text-ink-faint">
                아직 수집 이력이 없습니다. 처음 실행하는 시군구는 이번에 수집하고, 다음 24시간은 캐시를 씁니다.
              </p>
            )}
          </section>

          <section className="panel px-4 py-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold text-ink">인접 농지 채우기</h2>
              <span className="text-[10.5px] text-ink-faint">
                남은 후보 {syncStatus?.pendingFarmland ?? 0}건
              </span>
            </div>
            <p className="mt-1 text-[10.5px] leading-relaxed text-ink-faint">
              팜맵은 응답이 1콜당 약 1초라 한 번의 실행(60초)에서 모든 후보의 인접 필지를 채울 수 없습니다.
              파이프라인은 시간 안에서 채우고 나머지를 &lsquo;수집 대기&rsquo;로 남기며, <b className="text-ink-dim">파이프라인을
              직접 실행했을 때</b>는 남은 건을 자동으로 이어서 채웁니다(버튼을 따로 누를 필요 없음). 화면을 열기만
              해서는 외부 호출을 하지 않습니다. 이미 채운 후보의 필지·점수는 재수집 때 지워지지 않습니다.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => void runEnrich({ origin: "manual" })}
                disabled={enriching || (syncStatus?.pendingFarmland ?? 0) === 0}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-sky-500/40 bg-sky-500/15 px-4 py-2 text-[12.5px] font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
              >
                {enriching ? <Spinner /> : "⛳"} {enriching ? `인접 농지 채우는 중… (${enrichRound}차)` : "인접 농지 채우기"}
              </button>
              {enriching ? (
                <button
                  type="button"
                  onClick={() => {
                    enrichStopRef.current = true;
                    setEnrichNote((prev) => `${prev ? `${prev}\n` : ""}현재 차수(최대 45초)가 끝나면 멈춥니다…`);
                  }}
                  className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[12px] font-semibold text-rose-300 hover:bg-rose-500/20"
                >
                  ■ 중지
                </button>
              ) : null}
            </div>
            {enrichNote ? <p className="mt-2 whitespace-pre-line text-[10.5px] text-ink-dim">{enrichNote}</p> : null}
            {enrichError ? <p className="mt-2 text-[10.5px] text-rose-300">{enrichError}</p> : null}
          </section>

          <section className="panel px-4 py-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold text-ink">연동 상태</h2>
              <span className="text-[10.5px] text-ink-faint">값은 표시하지 않습니다</span>
            </div>
            <div className="mt-3 space-y-4">
              {envGroups.map((group) => (
                <div key={group}>
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-ink-faint">{group}</div>
                  <div className="mt-1.5 space-y-1.5">
                    {(config?.env ?? [])
                      .filter((item) => item.group === group)
                      .map((item) => (
                        <div key={item.key} className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11.5px] text-ink-dim">{item.label}</div>
                            <div className="mono truncate text-[10px] text-ink-faint">{item.key}</div>
                          </div>
                          <span
                            className={`mt-0.5 shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                              item.configured
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                : item.required
                                  ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                                  : "border-line text-ink-faint"
                            }`}
                          >
                            {item.configured ? "설정됨" : item.required ? "필요" : "미설정"}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 rounded-lg border border-line-soft bg-canvas/40 px-3 py-2.5 text-[10.5px] leading-relaxed text-ink-faint">
              저장소: <b className="text-ink-dim">{config?.store.name ?? "-"}</b>
              <br />
              {config?.store.detail}
            </div>
          </section>

          <section className="panel px-4 py-4 text-[11px] leading-relaxed text-ink-dim">
            <h2 className="text-[13px] font-semibold text-ink">설정 방법</h2>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4">
              <li>
                <b className="text-ink-dim">data.go.kr</b>에서 &lsquo;건축HUB 건축인허가정보&rsquo;·&lsquo;건축물대장정보&rsquo;
                활용신청 후 일반 인증키 발급
              </li>
              <li>
                <b className="text-ink-dim">vworld.kr</b> 오픈API 인증키 발급 후 사용 도메인 등록 (로컬은 localhost) —
                미설정 시 인접 농지만 &lsquo;미조회&rsquo;로 표시되고 나머지는 정상 동작합니다.
              </li>
              <li>
                <b className="text-ink-dim">NAVER API HUB</b>(네이버클라우드)에서 지역 검색 Application 등록 → Client ID·Secret
                (2026-07-31부터 네이버 개발자센터 검색 API 신규 등록 중단)
              </li>
              <li>
                <b className="text-ink-dim">카카오</b> 로컬 API 키 발급 (보조 검증)
              </li>
              <li>
                <b className="text-ink-dim">Firebase</b> 프로젝트 → Firestore(Spark) 생성 → 웹 앱 등록 후 projectId·apiKey
              </li>
              <li>
                프로젝트 루트 <code className="mono text-ink">.env.local</code>에 입력 후 서버 재시작
              </li>
            </ol>
            <pre className="mono mt-3 overflow-x-auto rounded-lg border border-line-soft bg-canvas/60 p-3 text-[10px] leading-relaxed text-ink-dim">{`DATA_GO_KR_API_KEY=
VWORLD_API_KEY=
VWORLD_DOMAIN=localhost
NAVER_API_HUB_CLIENT_ID=
NAVER_API_HUB_CLIENT_SECRET=
KAKAO_REST_API_KEY=
GOOGLE_MAPS_API_KEY=
FIREBASE_PROJECT_ID=
FIREBASE_API_KEY=`}</pre>
            <p className="mt-2 text-[10.5px] text-ink-faint">
              Firestore 보안 규칙(개발용): <code className="mono">nongji_candidates</code>(후보)와{" "}
              <code className="mono">nongji_region_sync</code>(시군구 캐시) 문서에 대해 읽기·쓰기를 허용해야 합니다. 캐시
              컬렉션 권한이 없으면 후보 컬렉션으로 자동 대체 저장합니다. 공개 데이터만 저장하고, 운영 시에는 인증을
              추가하세요.
            </p>
          </section>
        </div>

        <div className="space-y-5">
          {summary ? (
            <section className="panel px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] text-ink-faint">마지막 실행 {formatDateTime(summary.finishedAt)}</div>
                  <div className="mt-0.5 text-[13px] font-semibold text-ink">
                    후보 {summary.candidates.length}건 · 신규 {summary.counts.inserted} · 갱신 {summary.counts.updated}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    tone={summary.dataMode === "live" ? "ok" : summary.dataMode === "mock" ? "mock" : "warn"}
                  >
                    {dataModeLabel[summary.dataMode] ?? summary.dataMode}
                  </Badge>
                  <Link
                    href="/"
                    className="rounded-lg border border-line px-3 py-1.5 text-[11.5px] text-ink-dim hover:bg-white/5 hover:text-ink"
                  >
                    대시보드에서 보기 →
                  </Link>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-[11.5px] md:grid-cols-4">
                {[
                  ["수집", summary.counts.collected],
                  ["필터 통과", summary.counts.filtered],
                  ["인접 농지", summary.counts.withFarmland],
                  ["지도 검증", summary.counts.poiVerified],
                ].map(([label, value]) => (
                  <div key={String(label)} className="panel-soft px-3 py-2">
                    <div className="text-[10.5px] text-ink-faint">{label}</div>
                    <div className="mono mt-0.5 text-base font-semibold text-ink">{value}</div>
                  </div>
                ))}
              </div>
              {summary.cachedRegions.length > 0 ? (
                <div className="mt-3 rounded-lg border border-sky-500/20 bg-sky-500/[0.05] px-3 py-2 text-[10.5px] leading-relaxed text-sky-200/80">
                  <b className="text-sky-200">
                    {summary.cachedRegions.map((region) => region.regionName).join("·")}
                  </b>
                  은(는) 최근 {summary.regionSync.ttlHours}시간 내 수집 완료되어 외부 API를 호출하지 않았습니다. 기존
                  실데이터를 표시합니다
                  {summary.nextSyncAt ? ` (다음 갱신 가능: ${formatDateTime(summary.nextSyncAt)})` : ""}.
                </div>
              ) : null}
              {summary.landStatus === "unconfigured" ? (
                <div className="mt-2 rounded-lg border border-line-soft bg-canvas/40 px-3 py-2 text-[10.5px] leading-relaxed text-ink-faint">
                  인접 농지: 소스 미연동으로 미조회 — 가짜 필지를 만들지 않았습니다. 건축인허가·카카오 실영업은
                  실데이터입니다.
                </div>
              ) : null}
              {summary.landStatus === "pending" ? (
                <div className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.05] px-3 py-2 text-[10.5px] leading-relaxed text-amber-200/80">
                  인접 농지: 이번 실행에서는 함수 시간 안에서 일부만 조회했습니다. 남은 후보는 자동으로 이어서 채우고
                  점수를 다시 계산합니다 (이미 채워 둔 후보의 필지는 그대로 보존).
                </div>
              ) : null}
              {summary.warnings.length > 0 ? (
                <ul className="mt-3 space-y-1 rounded-lg border border-amber-500/20 bg-amber-500/[0.05] px-3 py-2 text-[10.5px] text-amber-200/80">
                  {summary.warnings.map((warning) => (
                    <li key={warning}>· {warning}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          <section className="panel px-5 py-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold text-ink">단계별 실행 로그</h2>
              {running ? (
                <span className="inline-flex items-center gap-2 text-[11px] text-ink-faint">
                  <Spinner size={12} /> 실행 중
                </span>
              ) : (
                <span className="text-[11px] text-ink-faint">{summary ? `${summary.stages.length}단계 기록` : "대기 중"}</span>
              )}
            </div>

            {!summary && !running ? (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
                <div className="text-2xl">🗂</div>
                <p className="text-[12.5px] text-ink-dim">실행하면 단계별 수집 건수·소요 시간·실패 사유가 여기에 기록됩니다.</p>
                <p className="text-[10.5px] text-ink-faint">
                  연동되지 않은 출처는 비워 두고 화면에 &lsquo;미조회&rsquo;로 표시합니다 (가짜 데이터 없음).
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-0">
                {(summary?.stages ?? []).map((stage, index) => {
                  const style = stageStatusStyle[stage.status];
                  return (
                    <div key={`${stage.stage}-${index}`} className="relative flex gap-3 pb-5 last:pb-0">
                      <div className="relative flex flex-col items-center">
                        <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${style.dot}`} />
                        {index < (summary?.stages.length ?? 0) - 1 ? (
                          <span className="mt-1 w-px flex-1 bg-line" />
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-[12px] font-medium text-ink">{STAGE_LABEL[stage.stage] ?? stage.stage}</span>
                          <span className={`text-[10.5px] font-semibold ${style.text}`}>{style.label}</span>
                          <span className="mono text-[10px] text-ink-faint">{stage.durationMs}ms</span>
                          {stage.count !== null ? (
                            <span className="mono rounded border border-line px-1.5 text-[10px] text-ink-dim">
                              {stage.count}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-ink-dim">{stage.message}</p>
                        {stage.details.length > 0 ? (
                          <ul className="mt-1 space-y-0.5">
                            {stage.details.map((detail) => (
                              <li key={detail} className="text-[10.5px] text-ink-faint">
                                · {detail}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
                {running ? (
                  <div className="mb-2 flex items-center gap-2 text-[11px] text-ink-faint">
                    <Spinner size={12} /> 다음 단계를 처리하고 있습니다…
                  </div>
                ) : null}
                {running ? (
                  <ul className="mb-3 space-y-0.5 pl-6 text-[10.5px] text-ink-faint">
                    {(["cache", "collect", "filter", "spatial", "poi", "score", "store"] as const)
                      .filter((stage) => !(summary?.stages ?? []).some((log) => log.stage === stage))
                      .map((stage) => (
                        <li key={`pending-${stage}`}>· {STAGE_LABEL[stage] ?? stage} — 대기</li>
                      ))}
                  </ul>
                ) : null}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
