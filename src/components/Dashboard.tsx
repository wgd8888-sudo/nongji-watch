"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Candidate, DataMode, DataStatus, Region, RegionSyncView, RunSummary } from "@/lib/types";
import { CandidateDrawer } from "./CandidateDrawer";
import { FieldNotesBackup } from "./FieldNotesBackup";
import { NearbyRegionPicker } from "./NearbyRegionPicker";
import { EmptyState, GradeBadge, ScoreDial, Spinner, StatCard, StatusBadge, VehicleBadge } from "./ui";
import { formatDateTime, formatNumber } from "@/lib/format";
import { todayISO } from "@/lib/config/options";
import { DATA_STATUS_LABEL, GRADE_LABEL } from "@/lib/constants";
import { PRIORITY_GROUP_ORDER_NOTE, priorityGroupOf, priorityReasonOf, vehicleProfileOf } from "@/lib/priority";
import {
  buildRegionSyncRows,
  candidateCountsByRegion,
  emptyRegionNoteText,
  ensureRegionInRun,
  ensureRegionSelected,
  regionSummaryText,
  runnableRegionCodes,
  visibleRegionRows,
} from "@/lib/region-status";
import { siteAnalysisOf } from "@/lib/site-analysis";
import { FIELD_NOTES_EVENT, hasVisitRecord, readFieldNotes, type FieldNotes } from "@/lib/field-notes";
import { exportFileNameOf, requestExport, saveBlobAsFile } from "@/lib/export-download";
import { fieldProgressLabel, fieldProgressOf, fieldProgressText, visitBadgeOf } from "@/lib/field-progress";
import {
  ADJACENT_FILTER_OPTIONS,
  adjacentFilterCounts,
  adjacentProfileOf,
  adjacentProfileText,
  adjacentProfileTitle,
  adjacentRiskText,
  matchesAdjacentFilter,
  type AdjacentFilter,
} from "@/lib/adjacent-risk";
import {
  FIELD_SORT_OPTIONS,
  matchesTownFilter,
  sortCandidatesForField,
  visitPlanChipText,
  visitPlanGroupTitle,
  visitPlanGroupsOf,
  visitPlanSummaryText,
  type FieldSortMode,
} from "@/lib/field-plan";
import {
  NAME_FILTER_OPTIONS,
  candidateSearchText,
  matchesNameFilter,
  resolveDisplayName,
  type NameFilter,
} from "@/lib/display-name";
import { drawerPositionOf } from "@/lib/drawer-nav";
import { dashboardFilterStateOf, dashboardFiltersFromSearch, dashboardFiltersToQuery } from "@/lib/dashboard-url";

interface CandidatesResponse {
  candidates: Candidate[];
  total: number;
  error?: string;
}

interface ConfigResponse {
  regions: Region[];
  dataMode: DataMode;
  landStatus?: "live" | "unconfigured";
  parcelSource?: { kind: "vworld" | "farmmap" | null; name: string; label: string; live: boolean };
}

const DEFAULT_REGION_CODES = ["43750", "43770"];
/** 한 번 실행에 권장하는 시군구 수 (Vercel Hobby 함수 60초 제한) */
const RECOMMENDED_MAX_REGIONS = 3;

interface RegionOption {
  code: string;
  name: string;
  sido?: string;
}

export function Dashboard() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);
  /** CSV 내보내기 안내 (현장 기록 포함 여부) */
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [runNote, setRunNote] = useState<string | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [landUnconfigured, setLandUnconfigured] = useState(false);

  const [regionFilter, setRegionFilter] = useState<string[]>([]);
  const [gradeFilter, setGradeFilter] = useState<string[]>([]);
  const [nameFilter, setNameFilter] = useState<NameFilter>("all");
  /** 차량유입 높은 업종만 보기 (현장 확인 1순위) */
  const [vehicleHighOnly, setVehicleHighOnly] = useState(false);
  /** 현장 방문 기록이 있는 후보만 보기 (기록은 이 브라우저에만 저장됨) */
  const [visitOnly, setVisitOnly] = useState(false);
  /** 아직 방문 기록이 없는(미확인) 후보만 보기 — 방문 계획용 */
  const [unvisitedOnly, setUnvisitedOnly] = useState(false);
  /** 동선(읍면) 필터 — 한 동네만 골라 보기 (`시군구코드:읍면이름`) */
  const [townFilter, setTownFilter] = useState<string | null>(null);
  /** 인접 농지 정황 필터 — 전 인접 / 경계 10m 이내 / 대규모 필지 */
  const [adjacentFilter, setAdjacentFilter] = useState<AdjacentFilter | null>(null);
  /** 목록 정렬 — 기본 우선순위 / 미확인·고득점 / 점수 높은 순 */
  const [sortMode, setSortMode] = useState<FieldSortMode>("priority");
  /** 브라우저에 저장된 현장 방문 기록 (드로어에서 저장하면 이벤트로 다시 읽는다) */
  const [fieldNotes, setFieldNotes] = useState<FieldNotes>({});
  const [query, setQuery] = useState("");
  /** 주소(URL)의 필터를 한 번 읽었는가 — 읽기 전에는 주소를 덮어쓰지 않는다 */
  const [urlReady, setUrlReady] = useState(false);
  /** 주소에 담겨 온 지역 필터 (설정 목록이 기본 지역으로 덮어쓰지 않게) */
  const urlRegionRef = useRef<string[] | null>(null);

  const [baseDate, setBaseDate] = useState(todayISO());
  const [months, setMonths] = useState(18);
  const [minPyeong, setMinPyeong] = useState(30);
  const [maxPyeong, setMaxPyeong] = useState(200);
  const [radiusM, setRadiusM] = useState(30);
  const [runRegions, setRunRegions] = useState<string[]>(DEFAULT_REGION_CODES);
  /** 위치 조회로 확인된 지역 이름 (설정 목록·후보에 없는 코드도 칩으로 보여주기 위해) */
  const [knownRegions, setKnownRegions] = useState<Record<string, RegionOption>>({});
  /** 인접 농지 출처 (팜맵 판독 · 연속지적도) */
  const [parcelSource, setParcelSource] = useState<ConfigResponse["parcelSource"]>(undefined);
  /** 시군구 수집 캐시 상태 (지역 칩 옆에 마지막 수집·캐시 만료 시각을 보여 준다) */
  const [syncRegions, setSyncRegions] = useState<RegionSyncView[]>([]);
  const [cacheTtlHours, setCacheTtlHours] = useState(24);
  const [cacheLockMinutes, setCacheLockMinutes] = useState(3);
  const [nowMs, setNowMs] = useState(() => Date.now());
  /** 후보 0건으로 남은 이전 지역(수집 흔적)도 지역 칩·상태 줄에 보여 줄지 (화면에만 적용) */
  const [showEmptyRegions, setShowEmptyRegions] = useState(false);
  /** 지역 상태 줄에서 방금 수집을 시작한 지역 (진행 안내용) */
  const [collectingRegion, setCollectingRegion] = useState<string | null>(null);

  const loadSyncStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/pipeline", { cache: "no-store" });
      const data = (await response.json()) as { regions?: RegionSyncView[]; ttlHours?: number; lockMinutes?: number };
      setSyncRegions(Array.isArray(data.regions) ? data.regions : []);
      if (typeof data.ttlHours === "number" && data.ttlHours > 0) setCacheTtlHours(data.ttlHours);
      if (typeof data.lockMinutes === "number" && data.lockMinutes > 0) setCacheLockMinutes(data.lockMinutes);
    } catch {
      // 캐시 상태는 보조 정보이므로 실패해도 목록을 막지 않는다.
    }
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  // 현장 방문 기록은 localStorage에만 있다 — 드로어 저장·다른 탭 변경을 목록 필터에 반영한다.
  useEffect(() => {
    const sync = () => setFieldNotes(readFieldNotes());
    sync();
    window.addEventListener(FIELD_NOTES_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(FIELD_NOTES_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  // 주소에 담아 온 필터를 한 번 읽어 화면 상태로 옮긴다(새로고침·/reports에서 돌아올 때).
  useEffect(() => {
    const initial = dashboardFiltersFromSearch(window.location.search);
    urlRegionRef.current = initial.regions.length > 0 ? initial.regions : null;
    if (initial.regions.length > 0) setRegionFilter(initial.regions);
    if (initial.grades.length > 0) setGradeFilter(initial.grades);
    if (initial.name !== "all") setNameFilter(initial.name);
    if (initial.vehicleHighOnly) setVehicleHighOnly(true);
    if (initial.adjacent) setAdjacentFilter(initial.adjacent);
    if (initial.visit === "recorded") setVisitOnly(true);
    else if (initial.visit === "unvisited") setUnvisitedOnly(true);
    if (initial.town) setTownFilter(initial.town);
    if (initial.sort !== "priority") setSortMode(initial.sort);
    if (initial.query) setQuery(initial.query);
    setUrlReady(true);
  }, []);

  // 화면 필터가 바뀔 때마다 주소를 같은 값으로 맞춘다 — 링크를 복사하거나 새로고침해도 보던 목록이 열린다.
  // (히스토리를 쌓지 않는 replaceState — 뒤로 가기는 이전 페이지로 간다)
  useEffect(() => {
    if (!urlReady) return;
    const state = dashboardFilterStateOf({
      regions: regionFilter,
      grades: gradeFilter,
      name: nameFilter,
      vehicleHighOnly,
      adjacent: adjacentFilter,
      visitOnly,
      unvisitedOnly,
      town: townFilter,
      sort: sortMode,
      query,
    });
    const qs = dashboardFiltersToQuery(state);
    const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (url !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(null, "", url);
    }
  }, [
    urlReady,
    regionFilter,
    gradeFilter,
    nameFilter,
    vehicleHighOnly,
    adjacentFilter,
    visitOnly,
    unvisitedOnly,
    townFilter,
    sortMode,
    query,
  ]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/candidates", { cache: "no-store" });
      const data = (await response.json()) as CandidatesResponse;
      if (!response.ok) throw new Error(data.error ?? "후보를 불러오지 못했습니다");
      setCandidates(data.candidates);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "후보를 불러오지 못했습니다");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadSyncStatus();
    fetch("/api/config")
      .then((r) => r.json())
      .then((data: ConfigResponse) => {
        setLandUnconfigured(data.landStatus === "unconfigured");
        setParcelSource(data.parcelSource);
        if (Array.isArray(data.regions) && data.regions.length > 0) {
          setRegions(data.regions);
          const active = data.regions.filter((r) => r.active).map((r) => r.code);
          if (active.length > 0) {
            setRunRegions(active);
            // 주소에 지역 필터가 담겨 있으면 그대로 둔다(새로고침해도 보던 지역 유지).
            if (!urlRegionRef.current) setRegionFilter(active);
          }
        }
      })
      .catch(() => undefined);
  }, [load]);

  const runPipeline = useCallback(async (regionOverride?: string[]) => {
    setRunning(true);
    setRunNote(null);
    const targetRegions = regionOverride && regionOverride.length > 0 ? regionOverride : runRegions;
    try {
      const response = await fetch("/api/pipeline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseDate,
          months,
          minPlatAreaM2: Math.round(minPyeong * 3.305785),
          maxPlatAreaM2: Math.round(maxPyeong * 3.305785),
          radiusM,
          regionCodes: targetRegions,
        }),
      });
      const data = (await response.json()) as { ok: boolean; summary?: RunSummary; error?: string };
      if (!response.ok || !data.ok || !data.summary) throw new Error(data.error ?? "파이프라인 실행 실패");
      const summary = data.summary;
      const notes: string[] = [];
      if (summary.executedRegions.length > 0) {
        notes.push(
          `실행 완료 · 후보 ${summary.candidates.length}건 · 신규 ${summary.counts.inserted}건 / 갱신 ${summary.counts.updated}건 · ${(
            summary.durationMs / 1000
          ).toFixed(1)}초`,
        );
      }
      if (summary.cachedRegions.length > 0) {
        const names = summary.cachedRegions.map((region) => region.regionName).join("·");
        const next = summary.nextSyncAt ? formatDateTime(summary.nextSyncAt) : null;
        notes.push(
          `${names}은(는) 최근 ${summary.regionSync.ttlHours}시간 내 수집 완료되어 외부 API 호출 없이 기존 실데이터를 표시합니다${
            next ? ` (다음 갱신 가능: ${next})` : ""
          }.`,
        );
      }
      if (summary.skippedRegions.length > 0) {
        notes.push(
          summary.skippedRegions
            .map((region) => `${region.regionName}: ${region.message}`)
            .join(" · "),
        );
      }
      setRunNote(notes.join(" "));
      await load();
      await loadSyncStatus();
    } catch (err) {
      setRunNote(err instanceof Error ? err.message : "파이프라인 실행 실패");
    } finally {
      setRunning(false);
    }
  }, [baseDate, months, minPyeong, maxPyeong, radiusM, runRegions, load, loadSyncStatus]);

  /**
   * 지역 상태 줄에서 지역 하나를 수집한다.
   * 목록 필터와 실행 지역에 그 지역을 더해, 수집이 끝나면 결과가 화면에 그대로 보이게 한다.
   */
  const collectRegion = useCallback(
    (code: string) => {
      setCollectingRegion(code);
      setRegionFilter((prev) => ensureRegionSelected(prev, code));
      setRunRegions((prev) => ensureRegionInRun(prev, code));
      void runPipeline([code]).finally(() => setCollectingRegion(null));
    },
    [runPipeline],
  );

  // 상호 필터는 마지막에 적용해, 버튼 옆 숫자가 현재 지역·등급·검색 조건 안의 건수를 보여주게 한다.
  const scoped = useMemo(() => {
    return candidates.filter((candidate) => {
      if (regionFilter.length > 0 && !regionFilter.includes(candidate.sigunguCode)) return false;
      if (gradeFilter.length > 0 && !gradeFilter.includes(candidate.score.grade)) return false;
      if (query.trim()) {
        // 지도 POI에서 확인된 상호도 검색된다 (인허가 상호가 없어도 상호로 찾을 수 있게).
        const haystack = candidateSearchText(candidate);
        if (!haystack.includes(query.trim().toLowerCase())) return false;
      }
      return true;
    });
  }, [candidates, regionFilter, gradeFilter, query]);

  /** 현장 동선(읍면 묶음) — 동선 필터를 적용하기 전 후보 기준으로 센다 */
  const townGroups = useMemo(() => visitPlanGroupsOf(scoped, fieldNotes), [scoped, fieldNotes]);
  const townPlanSummary = visitPlanSummaryText(townGroups);
  /** 동선 필터까지 적용한 지금 화면의 후보 범위 */
  const townScoped = useMemo(
    () => (townFilter ? scoped.filter((candidate) => matchesTownFilter(candidate, [townFilter])) : scoped),
    [scoped, townFilter],
  );

  const nameCounts = useMemo(
    () => ({
      all: townScoped.length,
      with: townScoped.filter((candidate) => matchesNameFilter(candidate, "with")).length,
      without: townScoped.filter((candidate) => matchesNameFilter(candidate, "without")).length,
    }),
    [townScoped],
  );

  const filtered = useMemo(
    () =>
      sortCandidatesForField(
        townScoped
          .filter((candidate) => matchesNameFilter(candidate, nameFilter))
          .filter((candidate) => !vehicleHighOnly || vehicleProfileOf(candidate).tier === "high")
          .filter((candidate) => !adjacentFilter || matchesAdjacentFilter(candidate, adjacentFilter))
          .filter((candidate) => !visitOnly || hasVisitRecord(fieldNotes[candidate.id]))
          .filter((candidate) => !unvisitedOnly || !hasVisitRecord(fieldNotes[candidate.id])),
        fieldNotes,
        sortMode,
      ),
    [townScoped, nameFilter, vehicleHighOnly, adjacentFilter, visitOnly, unvisitedOnly, fieldNotes, sortMode],
  );

  /** 인접 정황 필터별 후보 수 (지역·등급·동선 조건 안에서) */
  const adjacentCounts = useMemo(() => adjacentFilterCounts(townScoped), [townScoped]);

  /** 현재 지역·등급·검색 조건 안에서 방문 기록이 있는 후보 수 (필터 버튼 옆 숫자) */
  const visitCount = useMemo(
    () => townScoped.filter((candidate) => hasVisitRecord(fieldNotes[candidate.id])).length,
    [townScoped, fieldNotes],
  );
  /** 같은 범위에서 아직 방문하지 않은 후보 수 (🎯 미확인만 버튼 옆 숫자) */
  const unvisitedCount = townScoped.length - visitCount;

  /** 지금 목록에 보이는 후보 기준의 현장 확인 진행률 (방문·체크·사진) */
  const fieldProgress = useMemo(() => fieldProgressOf(filtered, fieldNotes), [filtered, fieldNotes]);
  const fieldProgressSummary = fieldProgressText(fieldProgress);

  const stats = useMemo(() => {
    const high = filtered.filter((c) => c.score.grade === "high").length;
    const withFarm = filtered.filter((c) => c.farmlandStats.total > 0).length;
    const verified = filtered.filter((c) => c.poi.status === "verified").length;
    const vehicleHigh = filtered.filter((c) => vehicleProfileOf(c).tier === "high").length;
    const avg = filtered.length > 0 ? Math.round(filtered.reduce((sum, c) => sum + c.score.score, 0) / filtered.length) : 0;
    return { high, withFarm, verified, vehicleHigh, avg };
  }, [filtered]);

  const lastUpdated = useMemo(() => {
    if (candidates.length === 0) return null;
    return candidates.reduce((latest, c) => (c.lastSeenAt > latest ? c.lastSeenAt : latest), candidates[0].lastSeenAt);
  }, [candidates]);

  /** 후보별 인접 농지 조회 상태 (상태 필드가 없는 옛 문서는 미연동으로 본다) */
  const candidateLandStatus = (candidate: Candidate): DataStatus => candidate.landStatus ?? "unconfigured";
  const landSourceLabel =
    parcelSource?.kind === "farmmap" ? "출처: 팜맵 판독" : parcelSource?.kind === "vworld" ? "출처: 연속지적도" : null;
  const pendingFarmlandCount = candidates.filter((candidate) => candidateLandStatus(candidate) === "pending").length;
  const anyLandUnconfigured = landUnconfigured || candidates.some((candidate) => candidateLandStatus(candidate) !== "verified");

  // 지역 칩: 설정 목록 + 이미 수집된 후보의 시군구 + 위치 조회로 확인된 시군구를 합친다.
  const regionOptions = useMemo<RegionOption[]>(() => {
    const map = new Map<string, RegionOption>();
    for (const region of regions) {
      map.set(region.code, { code: region.code, name: region.name, sido: region.sido });
    }
    for (const candidate of candidates) {
      if (!candidate.sigunguCode || map.has(candidate.sigunguCode)) continue;
      map.set(candidate.sigunguCode, {
        code: candidate.sigunguCode,
        name: candidate.sigunguName || candidate.sigunguCode,
      });
    }
    for (const region of Object.values(knownRegions)) {
      if (!map.has(region.code)) map.set(region.code, region);
    }
    return [...map.values()];
  }, [regions, candidates, knownRegions]);

  // 지역 칩·지역 수집 상태 줄이 같은 기준을 쓰도록 후보 수·캐시 상태를 한 번에 계산한다.
  const candidateCounts = useMemo(() => candidateCountsByRegion(candidates), [candidates]);
  const regionStatus = useMemo(
    () =>
      buildRegionSyncRows({
        syncRegions,
        options: regionOptions,
        selected: regionFilter,
        candidateCounts,
        nowMs,
        ttlMs: cacheTtlHours * 60 * 60 * 1000,
        lockMs: cacheLockMinutes * 60 * 1000,
      }),
    [syncRegions, regionOptions, regionFilter, candidateCounts, nowMs, cacheTtlHours, cacheLockMinutes],
  );
  const regionRowsShown = useMemo(
    () => visibleRegionRows(regionStatus.rows, { showTraces: showEmptyRegions }),
    [regionStatus.rows, showEmptyRegions],
  );
  const hiddenTraceCount = regionStatus.rows.length - regionRowsShown.length;
  const runnableSelectedCodes = useMemo(
    () => runnableRegionCodes(regionStatus.rows, { selectedOnly: true }),
    [regionStatus.rows],
  );

  /** 지역 칩을 골라 필터를 바꿀 때 선택 지역이 비면 “전체 보기”로 돌아간다. */
  const toggleRegionFilter = (code: string) => {
    setRegionFilter((prev) => (prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]));
  };

  /** 선택한 지역 중 지금 수집 가능한 곳만 모아 수집 */
  const collectSelectedRegions = useCallback(() => {
    if (runnableSelectedCodes.length === 0) return;
    void runPipeline(runnableSelectedCodes);
  }, [runnableSelectedCodes, runPipeline]);

  // 위치로 고른 시군구는 실행 대상과 목록 필터에 함께 적용한다.
  const handleNearbyChange = useCallback((codes: string[]) => {
    setRunRegions(codes);
    setRegionFilter(codes);
  }, []);

  const handleRegionsKnown = useCallback((list: RegionOption[]) => {
    setKnownRegions((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const item of list) {
        if (!item.code || next[item.code]) continue;
        next[item.code] = item;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, []);

  const toggle = (list: string[], value: string, setter: (next: string[]) => void) => {
    setter(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  };

  /** 지금 화면에 보이는 필터를 리포트·내보내기 링크로 넘긴다(필터된 목록 그대로). */
  const filterActive =
    regionFilter.length > 0 ||
    gradeFilter.length > 0 ||
    nameFilter !== "all" ||
    vehicleHighOnly ||
    Boolean(adjacentFilter) ||
    visitOnly ||
    unvisitedOnly ||
    Boolean(townFilter) ||
    sortMode !== "priority" ||
    Boolean(query.trim());

  const reportHref = useMemo(() => {
    const params = new URLSearchParams();
    if (regionFilter.length === 1) params.set("region", regionFilter[0]);
    if (gradeFilter.length === 1) params.set("grade", gradeFilter[0]);
    if (townFilter) params.set("dong", townFilter);
    if (nameFilter !== "all") params.set("name", nameFilter);
    if (vehicleHighOnly) params.set("vehicle", "high");
    if (adjacentFilter) params.set("adjacent", adjacentFilter);
    if (visitOnly) {
      // 방문 기록은 브라우저에만 있으므로, 지금 보이는 후보 ID를 그대로 넘겨 같은 목록을 연다.
      params.set("visit", "recorded");
      for (const candidate of filtered) params.append("id", candidate.id);
    }
    if (unvisitedOnly) {
      // 미확인도 브라우저 기록 기준이므로 지금 목록의 ID를 넘긴다.
      params.set("visit", "unvisited");
      for (const candidate of filtered) params.append("id", candidate.id);
    }
    if (sortMode !== "priority") params.set("sort", sortMode);
    if (query.trim()) params.set("q", query.trim());
    const qs = params.toString();
    return qs ? `/reports?${qs}` : "/reports";
  }, [regionFilter, gradeFilter, nameFilter, vehicleHighOnly, adjacentFilter, visitOnly, unvisitedOnly, townFilter, sortMode, filtered, query]);

  const exportQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (regionFilter.length > 0) params.set("region", regionFilter.join(","));
    if (gradeFilter.length > 0) params.set("grade", gradeFilter.join(","));
    if (townFilter) params.set("dong", townFilter);
    if (nameFilter !== "all") params.set("name", nameFilter);
    if (vehicleHighOnly) params.set("vehicle", "high");
    if (adjacentFilter) params.set("adjacent", adjacentFilter);
    if (visitOnly) {
      params.set("visit", "recorded");
      for (const candidate of filtered) params.append("id", candidate.id);
    }
    if (unvisitedOnly) {
      params.set("visit", "unvisited");
      for (const candidate of filtered) params.append("id", candidate.id);
    }
    if (sortMode !== "priority") params.set("sort", sortMode);
    if (query.trim()) params.set("q", query.trim());
    return params.toString();
  }, [regionFilter, gradeFilter, nameFilter, vehicleHighOnly, adjacentFilter, visitOnly, unvisitedOnly, townFilter, sortMode, filtered, query]);

  /** 지금 목록에 기록(체크 포함)이 있는 후보 수 — CSV에 함께 담기는 건수 */
  const fieldRecordCount = useMemo(
    () => filtered.filter((candidate) => Boolean(fieldNotes[candidate.id])).length,
    [filtered, fieldNotes],
  );

  /** 지금 화면의 필터 + 브라우저 현장 기록을 함께 담아 CSV로 받는다. */
  const exportCsv = useCallback(async () => {
    setExportingCsv(true);
    setExportNote(null);
    try {
      const { response, withFieldNotes } = await requestExport("csv", exportQuery, {
        notes: fieldNotes,
        ids: filtered.map((candidate) => candidate.id),
      });
      const blob = await response.blob();
      saveBlobAsFile(blob, exportFileNameOf(response, "csv"));
      if (fieldRecordCount > 0 && !withFieldNotes) {
        setExportNote("현장 기록은 이번 CSV에 포함하지 못했습니다(서버 기본 형식으로 내려받음).");
      }
    } finally {
      setExportingCsv(false);
    }
  }, [exportQuery, fieldNotes, filtered, fieldRecordCount]);

  /** 지금 목록(필터·정렬) 기준의 드로어 이전/다음 이동 */
  const drawerNavigation = useMemo(() => {
    if (!selected) return null;
    const position = drawerPositionOf(filtered, selected.id);
    if (!position) return null;
    const pick = (id: string | null) => (id ? filtered.find((candidate) => candidate.id === id) ?? null : null);
    return {
      position,
      onPrev: () => {
        const next = pick(position.prevId);
        if (next) setSelected(next);
      },
      onNext: () => {
        const next = pick(position.nextId);
        if (next) setSelected(next);
      },
    };
  }, [selected, filtered]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[22px] font-semibold tracking-tight text-ink">우선순위 후보</h1>
            {landSourceLabel ? (
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                인접 농지 {landSourceLabel}
              </span>
            ) : null}
            {pendingFarmlandCount > 0 ? (
              <a
                href="/pipeline"
                className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-300"
              >
                인접 농지 수집 대기 {pendingFarmlandCount}건 — 채우기
              </a>
            ) : null}
          </div>
          <p className="mt-1 text-[13px] text-ink-dim">
            소규모 근린생활시설 · 인접 전·답·과 필지 · 지도 실영업 여부를 교차 분석한 현장 확인 대상입니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <FieldNotesBackup />
          {lastUpdated ? (
            <span className="text-[11px] text-ink-faint">최근 수집 {formatDateTime(lastUpdated)}</span>
          ) : null}
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg border border-line px-3 py-1.5 text-[12px] text-ink-dim hover:bg-white/5 hover:text-ink"
          >
            새로고침
          </button>
          <Link
            href={reportHref}
            className="rounded-lg border border-line px-3 py-1.5 text-[12px] font-medium text-ink-dim hover:bg-white/5 hover:text-ink"
          >
            리포트 열기{filterActive ? ` (${filtered.length}건)` : ""}
          </Link>
          <button
            type="button"
            onClick={() => void exportCsv()}
            disabled={exportingCsv}
            className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-[12px] font-medium text-ink-dim hover:bg-white/5 hover:text-ink disabled:opacity-50"
            title={
              fieldRecordCount > 0
                ? `지금 화면의 필터가 적용된 후보 목록을 CSV로 받습니다 — 현장 기록 ${fieldRecordCount}건(방문일·주차·체크·사진 장수·메모)도 함께 담깁니다`
                : "지금 화면의 필터가 적용된 후보 목록을 CSV로 받습니다 (카카오맵·로드뷰 링크 포함)"
            }
          >
            {exportingCsv ? <Spinner size={12} /> : "⤓"} CSV
            {fieldRecordCount > 0 ? (
              <span className="text-[10px] text-sky-300/80">현장 {fieldRecordCount}</span>
            ) : null}
          </button>
          {exportNote ? <span className="text-[10.5px] text-amber-300/90">{exportNote}</span> : null}
        </div>
      </div>

      {anyLandUnconfigured ? (
        <div className="panel flex items-start gap-3 border-sky-500/25 bg-sky-500/[0.04] px-4 py-3">
          <span className="mt-0.5 text-sky-300">ⓘ</span>
          <div className="text-[12px] leading-relaxed text-sky-200/80">
            <p>
              <b className="text-sky-200">인접 농지: 일부 후보가 아직 조회되지 않았습니다</b> — 소스가 연동되지
              않았거나 수집 대기 중입니다. 가짜 필지를 만들지 않고 비워 두었습니다. 건축인허가·카카오 실영업은 100%
              실데이터입니다.
            </p>
            <p className="mt-1 text-sky-200/60">
              미조회 후보는 인접 농지 항목이 0점으로 계산되어 순위가 실제보다 낮게 나올 수 있습니다.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="후보" value={`${filtered.length}건`} hint={`전체 ${candidates.length}건`} accent="brand" />
        <StatCard label="우선 확인" value={`${stats.high}건`} hint={`평균 ${stats.avg}점 · 🚗 높음 ${stats.vehicleHigh}건`} accent="danger" />
        <StatCard
          label="인접 농지 보유"
          value={`${stats.withFarm}건`}
          hint={landUnconfigured ? "연속지적도 미연동 — 미조회" : "반경 내 전·답·과"}
          accent="amber"
        />
        <StatCard label="지도 검증 완료" value={`${stats.verified}건`} hint="POI 실영업 매칭" />
      </div>

      <div className="panel px-4 py-4 lg:px-5">
        <div className="mb-4 border-b border-line-soft pb-4">
          <NearbyRegionPicker
            selected={runRegions}
            onChange={handleNearbyChange}
            onRegionsKnown={handleRegionsKnown}
            defaultRegions={regions.map((region) => ({ code: region.code, name: region.name, sido: region.sido }))}
            recommendedMax={RECOMMENDED_MAX_REGIONS}
          />
          {regionStatus.rows.length > 0 ? (
            <div className="mt-3 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                <span className="text-[10.5px] font-medium text-ink-faint">지역 수집 상태</span>
                <span className="text-[10px] text-ink-faint">{regionSummaryText(regionStatus)}</span>
                {regionStatus.selectedCount > 0 && runnableSelectedCodes.length > 0 ? (
                  <button
                    type="button"
                    onClick={collectSelectedRegions}
                    disabled={running}
                    className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                    title="선택한 지역 중 캐시가 만료된 곳만 모아 수집합니다"
                  >
                    ▶ 선택 지역 {runnableSelectedCodes.length}곳 수집
                  </button>
                ) : null}
                {hiddenTraceCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setShowEmptyRegions(true)}
                    className="rounded-full border border-line px-2 py-0.5 text-[10px] text-ink-faint hover:text-ink-dim"
                  >
                    후보 0건 지역 {hiddenTraceCount}곳 보기
                  </button>
                ) : regionStatus.traceCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setShowEmptyRegions(false)}
                    className="rounded-full border border-line px-2 py-0.5 text-[10px] text-ink-faint hover:text-ink-dim"
                  >
                    후보 0건 지역 {regionStatus.traceCount}곳 숨기기
                  </button>
                ) : null}
                <Link href="/pipeline" className="text-[10px] text-ink-faint underline-offset-2 hover:text-ink-dim hover:underline">
                  상세
                </Link>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {regionRowsShown.map((row) => {
                  const state = row.window?.state ?? null;
                  const tone =
                    state === "expired" || state === "never"
                      ? "border-emerald-500/30 text-emerald-300"
                      : state === "expiring"
                        ? "border-amber-500/30 text-amber-300"
                        : state === "cooldown" || state === "error"
                          ? "border-rose-500/30 text-rose-300"
                          : "border-line text-ink-dim";
                  const syncView = syncRegions.find((item) => item.sigunguCd === row.code);
                  return (
                    <span
                      key={`sync-${row.code}`}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] ${tone} ${
                        row.selected ? "ring-1 ring-emerald-500/40" : ""
                      } ${row.trace ? "opacity-70" : ""}`}
                      title={`${row.name} · 후보 ${row.candidateCount}건 · ${
                        row.window?.note ?? "수집 기록이 아직 없습니다."
                      }${syncView?.lastSyncedAt ? ` (최근 수집 ${formatDateTime(syncView.lastSyncedAt)})` : ""}${
                        row.trace ? " · 후보 0건으로 남은 이전 지역 흔적(기록은 그대로 둡니다)" : ""
                      }`}
                    >
                      {row.selected ? <span className="text-[9px] font-semibold text-emerald-300">선택</span> : null}
                      <span className="font-medium">{row.name}</span>
                      {row.chipNote && row.chipNote !== `후보 ${row.candidateCount}` ? (
                        <span className="opacity-80">{row.chipNote}</span>
                      ) : null}
                      <span className="opacity-60">후보 {row.candidateCount}</span>
                      {row.trace ? <span className="opacity-70">흔적</span> : null}
                      {row.window?.runnable ? (
                        <button
                          type="button"
                          onClick={() => collectRegion(row.code)}
                          disabled={running}
                          className="rounded border border-current px-1 text-[9.5px] font-semibold hover:bg-white/10 disabled:opacity-50"
                          title="이 지역만 수집하고 목록에 그 지역을 함께 표시합니다"
                        >
                          {collectingRegion === row.code ? "수집 중" : "수집"}
                        </button>
                      ) : null}
                    </span>
                  );
                })}
              </div>
              {hiddenTraceCount > 0 ? (
                <p className="text-[10px] leading-relaxed text-ink-faint">{emptyRegionNoteText(hiddenTraceCount)}</p>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-ink-faint">지역</span>
            <button
              type="button"
              onClick={() => setRegionFilter([])}
              title="모든 지역의 후보를 봅니다"
              className={`rounded-full border px-3 py-1 text-[11.5px] transition-colors ${
                regionFilter.length === 0
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-line text-ink-faint hover:text-ink-dim"
              }`}
            >
              전체
              <span className="ml-1.5 text-[10.5px] opacity-70">{candidates.length}</span>
            </button>
            {regionRowsShown.map((row) => {
              const active = regionFilter.includes(row.code);
              const state = row.window?.state ?? null;
              const noteTone =
                state === "expired" || state === "never"
                  ? "text-emerald-300/80"
                  : state === "expiring"
                    ? "text-amber-300/80"
                    : state === "cooldown" || state === "error"
                      ? "text-rose-300/80"
                      : "text-ink-faint";
              return (
                <button
                  key={row.code}
                  type="button"
                  onClick={() => toggleRegionFilter(row.code)}
                  title={`${row.name} · 후보 ${row.candidateCount}건 · ${row.window?.note ?? "수집 기록 없음"}${
                    row.trace ? " · 후보 0건으로 남은 이전 지역" : ""
                  }`}
                  className={`rounded-full border px-3 py-1 text-[11.5px] transition-colors ${
                    active
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      : row.trace
                        ? "border-line/70 text-ink-faint/80 hover:text-ink-dim"
                        : "border-line text-ink-faint hover:text-ink-dim"
                  }`}
                >
                  {row.name}
                  <span className="ml-1.5 text-[10.5px] opacity-70">{row.candidateCount}</span>
                  {row.chipNote && row.chipNote !== `후보 ${row.candidateCount}` ? (
                    <span className={`ml-1 text-[9.5px] ${noteTone}`}>{row.chipNote}</span>
                  ) : null}
                </button>
              );
            })}
            {hiddenTraceCount > 0 ? (
              <button
                type="button"
                onClick={() => setShowEmptyRegions(true)}
                title="후보 0건으로 남은 이전 지역을 칩에 함께 보여 줍니다 (기록은 지우지 않습니다)"
                className="rounded-full border border-dashed border-line px-2.5 py-1 text-[10.5px] text-ink-faint hover:text-ink-dim"
              >
                + 후보 0건 {hiddenTraceCount}
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-ink-faint">등급</span>
            {(["high", "medium", "low"] as const).map((grade) => (
              <button
                key={grade}
                type="button"
                onClick={() => toggle(gradeFilter, grade, setGradeFilter)}
                className={`rounded-full border px-3 py-1 text-[11.5px] transition-colors ${
                  gradeFilter.includes(grade)
                    ? "border-white/20 bg-white/10 text-ink"
                    : "border-line text-ink-faint hover:text-ink-dim"
                }`}
              >
                {GRADE_LABEL[grade]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-ink-faint">상호</span>
            {NAME_FILTER_OPTIONS.map((option) => {
              const active = nameFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setNameFilter(option.value)}
                  className={`rounded-full border px-3 py-1 text-[11.5px] transition-colors ${
                    active
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      : "border-line text-ink-faint hover:text-ink-dim"
                  }`}
                >
                  {option.label}
                  <span className="ml-1.5 text-[10.5px] opacity-70">{nameCounts[option.value]}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-ink-faint">차량</span>
            <button
              type="button"
              onClick={() => setVehicleHighOnly((prev) => !prev)}
              title="카페·음식점·마트·물류처럼 차량이 몰리는 업종만 모아 봅니다"
              className={`rounded-full border px-3 py-1 text-[11.5px] transition-colors ${
                vehicleHighOnly
                  ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                  : "border-line text-ink-faint hover:text-ink-dim"
              }`}
            >
              🚗 차량유입 높음만
              <span className="ml-1.5 text-[10.5px] opacity-70">{stats.vehicleHigh}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-ink-faint">인접</span>
            {ADJACENT_FILTER_OPTIONS.map((option) => {
              const active = adjacentFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setAdjacentFilter(active ? null : option.value)}
                  title={`${option.hint} (다시 누르면 해제 — 한 번에 하나만 고를 수 있습니다)`}
                  className={`rounded-full border px-3 py-1 text-[11.5px] transition-colors ${
                    active
                      ? "border-orange-500/45 bg-orange-500/10 text-orange-300"
                      : "border-line text-ink-faint hover:text-ink-dim"
                  }`}
                >
                  {option.label}
                  <span className="ml-1.5 text-[10.5px] opacity-70">{adjacentCounts[option.value]}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-ink-faint">현장</span>
            <button
              type="button"
              onClick={() => {
                setUnvisitedOnly(false);
                setVisitOnly((prev) => !prev);
              }}
              title="이 브라우저에 방문일·주차·메모를 남긴 후보만 봅니다 (체크만 한 기록은 제외)"
              className={`rounded-full border px-3 py-1 text-[11.5px] transition-colors ${
                visitOnly
                  ? "border-sky-500/40 bg-sky-500/10 text-sky-300"
                  : "border-line text-ink-faint hover:text-ink-dim"
              }`}
            >
              📝 방문 기록 있음만
              <span className="ml-1.5 text-[10.5px] opacity-70">{visitCount}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setVisitOnly(false);
                setUnvisitedOnly((prev) => !prev);
              }}
              title="아직 현장에 가지 않은 후보만 봅니다 — 방문 계획을 세울 때 함께 쓰세요 (체크만 한 후보도 미확인에 포함)"
              className={`rounded-full border px-3 py-1 text-[11.5px] transition-colors ${
                unvisitedOnly
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                  : "border-line text-ink-faint hover:text-ink-dim"
              }`}
            >
              🎯 미확인만
              <span className="ml-1.5 text-[10.5px] opacity-70">{unvisitedCount}</span>
            </button>
            {visitCount > 0 && !visitOnly && !unvisitedOnly ? (
              <span className="text-[10px] text-ink-faint">방문 기록은 이 브라우저에만 저장됩니다</span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-ink-faint">정렬</span>
            <select
              value={sortMode}
              onChange={(event) => setSortMode(event.target.value as FieldSortMode)}
              title={FIELD_SORT_OPTIONS.find((option) => option.value === sortMode)?.hint}
              className="rounded-lg border border-line bg-canvas/60 px-2.5 py-1 text-[11.5px] text-ink-dim outline-none focus:border-emerald-500/40"
            >
              {FIELD_SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="상호 · 주소 · PNU 검색"
              className="w-56 rounded-lg border border-line bg-canvas/60 px-3 py-1.5 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:border-emerald-500/40"
            />
            {(regionFilter.length > 0 ||
              gradeFilter.length > 0 ||
              nameFilter !== "all" ||
              vehicleHighOnly ||
              Boolean(adjacentFilter) ||
              visitOnly ||
              unvisitedOnly ||
              Boolean(townFilter) ||
              sortMode !== "priority" ||
              query) ? (
              <button
                type="button"
                onClick={() => {
                  setRegionFilter([]);
                  setGradeFilter([]);
                  setNameFilter("all");
                  setVehicleHighOnly(false);
                  setAdjacentFilter(null);
                  setVisitOnly(false);
                  setUnvisitedOnly(false);
                  setTownFilter(null);
                  setSortMode("priority");
                  setQuery("");
                }}
                className="text-[11px] text-ink-faint underline-offset-2 hover:text-ink-dim hover:underline"
              >
                필터 초기화
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line-soft pt-4">
          <label className="flex flex-col gap-1">
            <span className="text-[10.5px] text-ink-faint">기준일</span>
            <input
              type="date"
              value={baseDate}
              onChange={(event) => setBaseDate(event.target.value)}
              className="rounded-lg border border-line bg-canvas/60 px-2.5 py-1.5 text-[12px] text-ink outline-none focus:border-emerald-500/40"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[10.5px] text-ink-faint">조회 기간(개월)</span>
            <input
              type="number"
              min={1}
              max={60}
              value={months}
              onChange={(event) => setMonths(Number(event.target.value) || 18)}
              className="mono w-24 rounded-lg border border-line bg-canvas/60 px-2.5 py-1.5 text-[12px] text-ink outline-none focus:border-emerald-500/40"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[10.5px] text-ink-faint">대지면적(평)</span>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                value={minPyeong}
                onChange={(event) => setMinPyeong(Number(event.target.value) || 0)}
                className="mono w-20 rounded-lg border border-line bg-canvas/60 px-2 py-1.5 text-[12px] text-ink outline-none focus:border-emerald-500/40"
              />
              <span className="text-ink-faint">~</span>
              <input
                type="number"
                min={1}
                value={maxPyeong}
                onChange={(event) => setMaxPyeong(Number(event.target.value) || 0)}
                className="mono w-20 rounded-lg border border-line bg-canvas/60 px-2 py-1.5 text-[12px] text-ink outline-none focus:border-emerald-500/40"
              />
            </div>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[10.5px] text-ink-faint">인접 반경(m)</span>
            <select
              value={radiusM}
              onChange={(event) => setRadiusM(Number(event.target.value))}
              className="rounded-lg border border-line bg-canvas/60 px-2.5 py-1.5 text-[12px] text-ink outline-none focus:border-emerald-500/40"
            >
              <option value={25}>25m</option>
              <option value={30}>30m</option>
            </select>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10.5px] text-ink-faint">실행 지역</span>
            {regionOptions.map((region) => (
              <button
                key={`run-${region.code}`}
                type="button"
                onClick={() => toggle(runRegions, region.code, setRunRegions)}
                className={`rounded-md border px-2 py-1 text-[11px] ${
                  runRegions.includes(region.code)
                    ? "border-sky-500/40 bg-sky-500/10 text-sky-300"
                    : "border-line text-ink-faint"
                }`}
              >
                {region.name}
              </button>
            ))}
          </div>

          <span className="ml-auto text-[10.5px] text-ink-faint">
            기간·평수·반경은 실행 시 적용 · 실행 지역 {runRegions.length}곳
          </span>
          <button
            type="button"
            onClick={() => void runPipeline()}
            disabled={running || runRegions.length === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-[12px] font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25 disabled:opacity-60"
          >
            {running ? <Spinner /> : <span>▶</span>}
            {running ? "실행 중" : "이 조건으로 실행"}
          </button>
        </div>

        {runNote ? <p className="mt-3 text-[11.5px] text-ink-dim">{runNote}</p> : null}
      </div>

      {townGroups.length > 1 ? (
        <div className="panel px-4 py-3 lg:px-5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[10.5px] font-medium text-ink-faint">방문 동선</span>
            <span className="text-[10px] text-ink-dim">{townPlanSummary}</span>
            {townFilter ? (
              <button
                type="button"
                onClick={() => setTownFilter(null)}
                className="rounded-full border border-line px-2 py-0.5 text-[10px] text-ink-faint hover:text-ink-dim"
              >
                동선 전체 보기
              </button>
            ) : null}
            <span className="ml-auto text-[10px] text-ink-faint">
              같은 읍면 후보를 묶었습니다 · 방문 기록은 이 브라우저에만 저장됩니다
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTownFilter(null)}
              title="지역 안의 모든 후보를 봅니다"
              className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                townFilter
                  ? "border-line text-ink-faint hover:text-ink-dim"
                  : "border-sky-500/40 bg-sky-500/10 text-sky-300"
              }`}
            >
              전체
              <span className="ml-1.5 text-[10px] opacity-70">{scoped.length}</span>
            </button>
            {townGroups.map((group) => {
              const active = townFilter === group.key;
              const done = group.unvisited === 0;
              return (
                <button
                  key={`town-${group.key}`}
                  type="button"
                  onClick={() => setTownFilter(active ? null : group.key)}
                  title={`${visitPlanGroupTitle(group)} — 누르면 이 읍면의 후보만 표시합니다`}
                  className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                    active
                      ? "border-sky-500/50 bg-sky-500/15 text-sky-200"
                      : done
                        ? "border-emerald-500/25 text-emerald-300/70 hover:text-emerald-200"
                        : group.unvisited >= 3
                          ? "border-amber-500/30 text-amber-300/80 hover:text-amber-200"
                          : "border-line text-ink-faint hover:text-ink-dim"
                  }`}
                >
                  {group.label}
                  <span className="ml-1.5 text-[10px] opacity-80">{visitPlanChipText(group)}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="panel overflow-hidden">
        {!loading && !error && fieldProgressSummary ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line-soft bg-white/[0.02] px-4 py-2.5 lg:px-5">
            <span className="text-[10.5px] font-medium text-ink-faint">현장 확인 진행</span>
            <div
              className="h-1.5 w-24 overflow-hidden rounded-full bg-white/10"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={fieldProgress.percent}
              aria-label={fieldProgressLabel(fieldProgress)}
            >
              <div
                className={`h-full rounded-full ${fieldProgress.percent > 0 ? "bg-sky-400/70" : "bg-white/10"}`}
                style={{ width: `${fieldProgress.percent}%` }}
              />
            </div>
            <span className="text-[10.5px] text-ink-dim">{fieldProgressSummary}</span>
            {fieldProgress.visited > 0 ? (
              <span className="text-[10px] text-ink-faint">방문 기록은 이 브라우저에만 저장됩니다</span>
            ) : null}
          </div>
        ) : null}
        {loading ? (
          <div className="flex items-center justify-center gap-3 py-20 text-sm text-ink-dim">
            <Spinner /> 후보를 불러오는 중입니다
          </div>
        ) : error ? (
          <div className="px-6 py-16 text-center text-sm text-rose-300">{error}</div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title={candidates.length === 0 ? "아직 수집된 후보가 없습니다" : "조건에 맞는 후보가 없습니다"}
            description={
              candidates.length === 0
                ? "파이프라인을 실행하면 건축인허가 수집부터 인접 농지 매칭·지도 검증까지 한 번에 처리합니다. 연동되지 않은 출처는 가짜 데이터 없이 미조회로 표시됩니다."
                : "필터를 풀거나 대지면적·기간 조건을 넓혀 다시 실행해 보세요."
            }
            action={
              candidates.length === 0 ? (
                <button
                  type="button"
                  onClick={() => void runPipeline()}
                  disabled={running}
                  className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-[12.5px] font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-60"
                >
                  {running ? <Spinner /> : "🌾"} {running ? "실행 중" : "지금 실행하기"}
                </button>
              ) : null
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-line bg-white/[0.02] text-[11px] text-ink-faint">
                  <th className="px-4 py-3 text-left font-medium">점수</th>
                  <th className="px-3 py-3 text-left font-medium">등급</th>
                  <th className="px-3 py-3 text-left font-medium" title={PRIORITY_GROUP_ORDER_NOTE}>
                    차량 유입
                  </th>
                  <th className="px-3 py-3 text-left font-medium">상호 / 주소</th>
                  <th className="px-3 py-3 text-left font-medium">지역</th>
                  <th className="px-3 py-3 text-right font-medium">대지</th>
                  <th className="px-3 py-3 text-center font-medium">인접 농지</th>
                  <th className="px-3 py-3 text-center font-medium">지도 검증</th>
                  <th className="px-3 py-3 text-right font-medium">최근 수집</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((candidate) => (
                  <tr
                    key={candidate.id}
                    onClick={() => setSelected(candidate)}
                    className="cursor-pointer border-b border-line-soft transition-colors last:border-0 hover:bg-white/[0.03]"
                  >
                    <td className="px-4 py-3">
                      <ScoreDial score={candidate.score.score} />
                    </td>
                    <td className="px-3 py-3">
                      <GradeBadge grade={candidate.score.grade} />
                    </td>
                    <td className="px-3 py-3">
                      {(() => {
                        const vehicle = vehicleProfileOf(candidate);
                        const group = priorityGroupOf(candidate);
                        return (
                          <div className="flex flex-col items-start gap-1">
                            <VehicleBadge
                              tier={vehicle.tier}
                              sector={vehicle.sector}
                              title={`${priorityReasonOf(candidate)}${
                                vehicle.evidence ? ` · 근거: ${vehicle.evidence}` : ""
                              }`}
                            />
                            {group === 2 ? (
                              <span className="text-[10px] text-ink-faint">수동 확인</span>
                            ) : null}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="max-w-[340px] px-3 py-3">
                      {(() => {
                        const display = resolveDisplayName(candidate);
                        const address =
                          candidate.address ||
                          `${candidate.sigunguName} ${candidate.legalDongName} ${candidate.jibun}`;
                        return (
                          <>
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`truncate ${
                                  display.source === "poi"
                                    ? "font-semibold text-emerald-200"
                                    : display.source === "none"
                                      ? "font-medium text-ink-faint"
                                      : "font-medium text-ink"
                                }`}
                              >
                                {display.name}
                              </span>
                              {display.source === "poi" ? (
                                <span className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                  지도 상호
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-ink-faint">
                              {display.source === "poi" ? "인허가 상호 없음 · " : null}
                              {display.source === "permit" && display.poiName && display.poiName !== display.name
                                ? `지도: ${display.poiName} · `
                                : null}
                              {address}
                            </div>
                            {(() => {
                              const badge = visitBadgeOf(fieldNotes[candidate.id]);
                              if (!badge) return null;
                              return (
                                <div className="mt-1">
                                  <span
                                    className={`inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                      badge.tone === "visited"
                                        ? "border-sky-500/40 bg-sky-500/10 text-sky-300"
                                        : badge.tone === "complaint"
                                          ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                                          : "border-line bg-white/5 text-ink-faint"
                                    }`}
                                    title={badge.title}
                                  >
                                    <span aria-hidden>📝</span>
                                    <span className="truncate">{badge.text}</span>
                                  </span>
                                </div>
                              );
                            })()}
                          </>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-3 text-ink-dim">
                      {candidate.sigunguName}
                      <span className="ml-1 text-[11px] text-ink-faint">{candidate.legalDongName}</span>
                    </td>
                    <td className="mono px-3 py-3 text-right text-ink-dim">
                      {formatNumber(candidate.platAreaPyeong, 1)}평
                      <div className="text-[10.5px] text-ink-faint">{formatNumber(candidate.platAreaM2)}㎡</div>
                      {(() => {
                        const site = siteAnalysisOf(candidate);
                        return site.valid ? (
                          <div className="text-[10px] text-ink-faint">
                            건폐율 {site.coveragePercent}% · 여유 {site.cars}대
                          </div>
                        ) : null;
                      })()}
                    </td>
                    <td className="px-3 py-3 text-center">
                      {candidateLandStatus(candidate) !== "verified" ? (
                        <span
                          className={`text-[11px] ${
                            candidateLandStatus(candidate) === "pending" ? "text-amber-300" : "text-ink-faint"
                          }`}
                          title={
                            candidateLandStatus(candidate) === "pending"
                              ? "팜맵 조회 대기 — 파이프라인 화면의 '인접 농지 채우기'로 이어서 수집합니다"
                              : "인접 농지 소스가 연동되지 않아 조회하지 않음"
                          }
                        >
                          {DATA_STATUS_LABEL[candidateLandStatus(candidate)]}
                        </span>
                      ) : candidate.farmlandStats.total > 0 ? (
                        <div className="flex flex-col items-center gap-1">
                          <span className="mono inline-flex items-center gap-1.5 rounded-md border border-line bg-canvas/40 px-2 py-0.5 text-[11px]">
                            <span className="text-rose-300">전 {candidate.farmlandStats.jeon}</span>
                            <span className="text-sky-300">답 {candidate.farmlandStats.dap}</span>
                            <span className="text-violet-300">과 {candidate.farmlandStats.gwa}</span>
                          </span>
                          {(() => {
                            const profile = adjacentProfileOf(candidate);
                            const risk = adjacentRiskText(profile);
                            if (!risk) return null;
                            return (
                              <span
                                title={adjacentProfileTitle(profile)}
                                className="rounded border border-orange-500/25 bg-orange-500/[0.06] px-1.5 py-0.5 text-[10px] text-orange-200/90"
                              >
                                {risk}
                              </span>
                            );
                          })()}
                        </div>
                      ) : (
                        <span className="text-[11px] text-ink-faint">없음</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center">
                      <StatusBadge status={candidate.poi.status} />
                    </td>
                    <td className="mono px-3 py-3 text-right text-[11px] text-ink-faint">
                      {candidate.lastSeenAt.slice(5, 10)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="text-[11px] leading-relaxed text-ink-faint">
        점수는 지도 장소 매칭 20 · 대지 대비 연면적 밀도 20 · 인접 전·답·과 필지 수 25 · 전(밭) 포함 20 · 대지
        여유(건폐율·주차 수용 여력) 15의 합산입니다(산식 v2, 100점). 건폐율이 높아 대지 안에 차를 세울 자리가 적을수록
        가점이 커집니다 — 여유가 넓은데 차량이 넘치는 경우는 드로어에서 따로 짚어 줍니다.
        <b className="text-ink-dim"> 방문 동선</b>은 주소의 읍면으로 후보를 묶어 미확인이 많은 곳부터 보여 주고,
        정렬을 <b className="text-ink-dim">미확인 · 고득점</b>으로 바꾸면 아직 가지 않은 후보가 점수 높은 순으로 먼저 나옵니다
        (체크만 한 후보도 미확인에 포함).
        기본 순서는 <b className="text-ink-dim">실영업 검증 + 차량유입 높은 업종(카페·음식점·마트·캠핑·세차·자재·물류)
        → 검증된 일반 업종 → 수동 확인</b>이며, 같은 단계끼리는 점수에 차량유입 가중(높음 +20 · 보통 +8)을 더한
        정렬 지수 · 점수 · 인접 필지 순으로 비교합니다. 인접 농지는 {landSourceLabel ?? "소스"} 기준이며, 판독되지 않은
        후보는 인접 농지 항목이 0점 처리됩니다. 후보를 누르면 정렬 근거와 인접 필지 PNU를 볼 수 있습니다.
        <b className="text-ink-dim"> 인접</b> 필터는 인접 필지의 지목·거리·면적으로 좁혀 봅니다 —
        <b className="text-ink-dim">전(밭) 인접</b>은 밭이 바로 옆인 곳, <b className="text-ink-dim">경계 10m 이내</b>는
        대지 경계에 붙거나 10m 안에 필지가 있는 곳, <b className="text-ink-dim">대규모 1,000㎡↑</b>는
        넘어오는 면적이 큰 곳입니다. 목록의 주황 배지도 같은 정황을 짧게 보여 줍니다.
        <b className="text-ink-dim"> 필터 유지</b>: 고른 필터는 주소에 함께 담겨 새로고침하거나 리포트에 다녀와도 그대로
        열립니다. 드로어에서는 <b className="text-ink-dim">◀ 이전 / 다음 ▶</b>(키보드 ←/→)으로 지금 목록을 따라가며 한 건씩
        확인하고 체크할 수 있습니다.
      </p>

      <CandidateDrawer candidate={selected} onClose={() => setSelected(null)} navigation={drawerNavigation} />
    </div>
  );
}
