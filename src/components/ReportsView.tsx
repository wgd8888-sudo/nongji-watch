"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Candidate, DataMode } from "@/lib/types";
import { CandidateDrawer } from "./CandidateDrawer";
import { FieldNotesBackup } from "./FieldNotesBackup";
import { FieldListPrintSheet } from "./FieldListPrintSheet";
import { EmptyState, GradeBadge, Spinner, StatusBadge, VehicleBadge } from "./ui";
import { formatDateTime, formatNumber } from "@/lib/format";
import { DATA_STATUS_LABEL, GRADE_LABEL } from "@/lib/constants";
import {
  NAME_FILTER_LABEL,
  candidateSearchText,
  matchesNameFilter,
  resolveDisplayName,
  type NameFilter,
} from "@/lib/display-name";
import { candidateMapLinks } from "@/lib/map-links";
import { FIELD_NOTES_EVENT, hasVisitRecord, readFieldNotes, type FieldNotes } from "@/lib/field-notes";
import { exportFileNameOf, requestExport, saveBlobAsFile } from "@/lib/export-download";
import { fieldProgressLabel, fieldProgressOf, fieldProgressText, visitBadgeOf } from "@/lib/field-progress";
import { fieldSheetRowsOf, fieldSheetSummaryText, fieldSheetTownSummaryText } from "@/lib/field-sheet";
import { drawerPositionOf } from "@/lib/drawer-nav";
import {
  FIELD_SORT_OPTIONS,
  matchesTownFilter,
  sortCandidatesForField,
  townLabelOfKey,
  visitPlanGroupsOf,
  type FieldSortMode,
} from "@/lib/field-plan";
import {
  ADJACENT_FILTER_OPTIONS,
  adjacentFilterLabelOf,
  matchesAdjacentFilter,
  parseAdjacentFilter,
  type AdjacentFilter,
} from "@/lib/adjacent-risk";
import {
  PRIORITY_GROUP_ORDER_NOTE,
  priorityReasonOf,
  vehicleProfileOf,
} from "@/lib/priority";

interface CandidatesResponse {
  candidates: Candidate[];
  total: number;
}

type Format = "csv" | "md";

export function ReportsView() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [grade, setGrade] = useState<string>("all");
  const [region, setRegion] = useState<string>("all");
  const [name, setName] = useState<NameFilter>("all");
  /** 🚗 차량유입 높은 업종만 (대시보드와 같은 기준) */
  const [vehicleHighOnly, setVehicleHighOnly] = useState(false);
  /** 대시보드에서 ‘방문 기록 있음만’으로 넘겨준 후보 ID (기록은 브라우저에만 있어 ID 목록으로 받는다) */
  const [ids, setIds] = useState<string[]>([]);
  const [visitOnly, setVisitOnly] = useState(false);
  /** 대시보드에서 ‘미확인만’으로 넘어온 경우 — 방문 기록 없는 후보만 */
  const [unvisitedOnly, setUnvisitedOnly] = useState(false);
  /** 대시보드에서 고른 동선(읍면) 필터 */
  const [townKeys, setTownKeys] = useState<string[]>([]);
  /** 대시보드에서 고른 정렬 */
  const [sortMode, setSortMode] = useState<FieldSortMode>("priority");
  /** 인접 농지 정황 필터 (전 인접 / 경계 10m 이내 / 대규모 필지) */
  const [adjacent, setAdjacent] = useState<AdjacentFilter | null>(null);
  const [query, setQuery] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [dataMode, setDataMode] = useState<DataMode | null>(null);
  const [landStatus, setLandStatus] = useState<"live" | "unconfigured" | null>(null);
  const [parcelSource, setParcelSource] = useState<{ kind: "vworld" | "farmmap" | null } | null>(null);
  const [downloading, setDownloading] = useState<Format | null>(null);
  /** 내보내기 안내 (현장 기록 포함 여부) */
  const [downloadNote, setDownloadNote] = useState<string | null>(null);
  /** 브라우저에 저장된 현장 방문 기록 (대시보드 드로어에서 저장한 기록도 이어받는다) */
  const [fieldNotes, setFieldNotes] = useState<FieldNotes>({});
  /** 목록 점검표 인쇄/PDF 문서를 열었는가 (인쇄 대화상자를 닫으면 되돌아온다) */
  const [printList, setPrintList] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/candidates", { cache: "no-store" });
      const data = (await response.json()) as CandidatesResponse;
      setCandidates(data.candidates ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    fetch("/api/config")
      .then((r) => r.json())
      .then((data: { dataMode: DataMode; landStatus?: "live" | "unconfigured"; parcelSource?: { kind: "vworld" | "farmmap" | null } }) => {
        setDataMode(data.dataMode);
        setLandStatus(data.landStatus ?? null);
        setParcelSource(data.parcelSource ?? null);
      })
      .catch(() => undefined);
  }, [load]);

  // 현장 방문 기록은 localStorage에만 있다 — 드로어 저장·다른 탭 변경을 리포트에도 바로 반영한다.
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

  // 대시보드의 '리포트 열기'가 넘겨준 필터를 이어받는다(현재 필터 그대로 내보내기).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gradeParam = params.get("grade");
    if (gradeParam === "high" || gradeParam === "medium" || gradeParam === "low") setGrade(gradeParam);
    const regionParam = params.get("region")?.split(",")[0]?.trim();
    if (regionParam) setRegion(regionParam);
    const nameParam = params.get("name");
    if (nameParam === "with" || nameParam === "without") setName(nameParam);
    if (params.get("vehicle") === "high") setVehicleHighOnly(true);
    setAdjacent(parseAdjacentFilter(params.get("adjacent")));
    if (params.get("visit") === "recorded") setVisitOnly(true);
    if (params.get("visit") === "unvisited") setUnvisitedOnly(true);
    const dongParams = params
      .getAll("dong")
      .flatMap((value) => value.split(","))
      .map((value) => value.trim())
      .filter(Boolean);
    if (dongParams.length > 0) setTownKeys(dongParams);
    const sortParam = params.get("sort");
    if (sortParam === "unvisited" || sortParam === "score") setSortMode(sortParam);
    const idParams = params.getAll("id").flatMap((value) => value.split(",")).map((value) => value.trim()).filter(Boolean);
    if (idParams.length > 0) setIds(idParams);
    const queryParam = params.get("q")?.trim();
    if (queryParam) setQuery(queryParam);
  }, []);

  const regions = useMemo(() => {
    const map = new Map<string, string>();
    for (const candidate of candidates) map.set(candidate.sigunguCode, candidate.sigunguName);
    return [...map.entries()];
  }, [candidates]);

  /** 동선(읍면) 선택지 — 지금 지역 조건 안의 후보를 읍면으로 묶는다 */
  const townOptions = useMemo(
    () =>
      visitPlanGroupsOf(
        region === "all" ? candidates : candidates.filter((candidate) => candidate.sigunguCode === region),
        fieldNotes,
      ),
    [candidates, region, fieldNotes],
  );

  const filtered = useMemo(
    () =>
      sortCandidatesForField(
        candidates.filter((candidate) => {
          if (grade !== "all" && candidate.score.grade !== grade) return false;
          if (region !== "all" && candidate.sigunguCode !== region) return false;
          if (!matchesNameFilter(candidate, name)) return false;
          if (vehicleHighOnly && vehicleProfileOf(candidate).tier !== "high") return false;
          if (adjacent && !matchesAdjacentFilter(candidate, adjacent)) return false;
          if (ids.length > 0 && !ids.includes(candidate.id)) return false;
          if (townKeys.length > 0 && !matchesTownFilter(candidate, townKeys)) return false;
          if (visitOnly && !hasVisitRecord(fieldNotes[candidate.id])) return false;
          if (unvisitedOnly && hasVisitRecord(fieldNotes[candidate.id])) return false;
          if (query.trim() && !candidateSearchText(candidate).includes(query.trim().toLowerCase())) return false;
          return true;
        }),
        fieldNotes,
        sortMode,
      ),
    [candidates, grade, region, name, vehicleHighOnly, adjacent, ids, townKeys, visitOnly, unvisitedOnly, fieldNotes, sortMode, query],
  );

  /** 지금 목록에 기록(체크 포함)이 있는 후보 수 — 내보내기에 함께 담기는 건수 */
  const recordCount = filtered.filter((candidate) => Boolean(fieldNotes[candidate.id])).length;

  const vehicleHighCount = useMemo(() => {
    return candidates.filter((candidate) => {
      if (grade !== "all" && candidate.score.grade !== grade) return false;
      if (region !== "all" && candidate.sigunguCode !== region) return false;
      if (!matchesNameFilter(candidate, name)) return false;
      return vehicleProfileOf(candidate).tier === "high";
    }).length;
  }, [candidates, grade, region, name]);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (grade !== "all") params.set("grade", grade);
    if (region !== "all") params.set("region", region);
    if (townKeys.length > 0) params.set("dong", townKeys.join(","));
    if (name !== "all") params.set("name", name);
    if (vehicleHighOnly) params.set("vehicle", "high");
    if (adjacent) params.set("adjacent", adjacent);
    if (visitOnly) params.set("visit", "recorded");
    if (unvisitedOnly) params.set("visit", "unvisited");
    if (ids.length > 0) for (const id of ids) params.append("id", id);
    if (sortMode !== "priority") params.set("sort", sortMode);
    if (query.trim()) params.set("q", query.trim());
    if (dataMode) params.set("dataMode", dataMode);
    return params.toString();
  }, [grade, region, townKeys, name, vehicleHighOnly, adjacent, visitOnly, unvisitedOnly, ids, sortMode, query, dataMode]);

  /** 리포트 머리말·화면에 보여 줄 현재 필터 */
  const filterLabels = useMemo(() => {
    const labels: string[] = [];
    if (vehicleHighOnly) labels.push("🚗 차량유입 높음만");
    const adjacentLabel = adjacentFilterLabelOf(adjacent);
    if (adjacentLabel) labels.push(`인접 ${adjacentLabel}`);
    if (visitOnly) labels.push(`📝 방문 기록 있음만 (${ids.length}건)`);
    if (unvisitedOnly) labels.push(`🎯 미확인만 (${ids.length}건)`);
    if (grade !== "all") labels.push(GRADE_LABEL[grade as "high" | "medium" | "low"]);
    if (region !== "all") labels.push(regions.find(([code]) => code === region)?.[1] ?? region);
    if (townKeys.length > 0) labels.push(`동선 ${townKeys.map((key) => townLabelOfKey(key)).join("·")}`);
    if (name !== "all") labels.push(NAME_FILTER_LABEL[name]);
    if (sortMode !== "priority") labels.push(`정렬 ${FIELD_SORT_OPTIONS.find((option) => option.value === sortMode)?.label ?? sortMode}`);
    if (query.trim()) labels.push(`검색 "${query.trim()}"`);
    return labels;
  }, [vehicleHighOnly, adjacent, visitOnly, unvisitedOnly, ids, grade, region, townKeys, name, sortMode, query, regions]);

  const buildMarkdown = useCallback(async (): Promise<string> => {
    const { response } = await requestExport("md", queryString, {
      notes: fieldNotes,
      ids: filtered.map((candidate) => candidate.id),
    });
    return await response.text();
  }, [queryString, fieldNotes, filtered]);

  const copyMarkdown = async () => {
    try {
      const markdown = await buildMarkdown();
      await navigator.clipboard.writeText(markdown);
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 2200);
    } catch {
      setCopyState("error");
    }
  };

  const download = async (format: Format) => {
    setDownloading(format);
    setDownloadNote(null);
    try {
      const { response, withFieldNotes } = await requestExport(format, queryString, {
        notes: fieldNotes,
        ids: filtered.map((candidate) => candidate.id),
      });
      const blob = await response.blob();
      saveBlobAsFile(blob, exportFileNameOf(response, format));
      if (recordCount > 0 && !withFieldNotes) {
        setDownloadNote("현장 기록은 이번 파일에 포함하지 못했습니다(서버 기본 형식으로 내려받음).");
      }
    } finally {
      setDownloading(null);
    }
  };

  const totalFarmland = filtered.reduce((sum, c) => sum + c.farmlandStats.total, 0);
  const generatedAt = new Date().toISOString();

  // 현장 확인 진행률 — 지금 리포트에 보이는 후보 기준(방문·체크만·사진)
  const fieldProgress = fieldProgressOf(filtered, fieldNotes);
  const fieldProgressSummary = fieldProgressText(fieldProgress);

  // 목록 점검표 — 지금 필터·동선·정렬 그대로의 순서를 A4 여러 장에 나눠 담는다.
  const sheetRows = useMemo(() => fieldSheetRowsOf(filtered, fieldNotes), [filtered, fieldNotes]);
  const sheetSummary = fieldSheetSummaryText(sheetRows);
  const sheetTownSummary = fieldSheetTownSummaryText(sheetRows);
  const closePrintList = useCallback(() => setPrintList(false), []);

  // 드로어 이전/다음 — 지금 리포트 목록(필터·정렬·점검표와 같은 순서)의 순서를 그대로 따른다.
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
      <div className="flex flex-wrap items-end justify-between gap-4 no-print">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-ink">현장 확인 · 신고 정리 리포트</h1>
          <p className="mt-1 text-[13px] text-ink-dim">
            표로 확인하고 CSV·Markdown으로 내려받아 현장 조사와 신고서 작성에 사용하세요.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={grade}
            onChange={(event) => setGrade(event.target.value)}
            className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-ink-dim outline-none"
          >
            <option value="all">전체 등급</option>
            <option value="high">우선 확인</option>
            <option value="medium">검토 필요</option>
            <option value="low">참고</option>
          </select>
          <select
            value={region}
            onChange={(event) => setRegion(event.target.value)}
            className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-ink-dim outline-none"
          >
            <option value="all">전체 지역</option>
            {regions.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
          <select
            value={townKeys[0] ?? "all"}
            onChange={(event) => setTownKeys(event.target.value === "all" ? [] : [event.target.value])}
            title="같은 읍면 후보만 묶어 봅니다 — 미확인/전체 건수"
            className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-ink-dim outline-none"
          >
            <option value="all">전체 동선</option>
            {townOptions.map((group) => (
              <option key={group.key} value={group.key}>
                {group.label} (미확인 {group.unvisited}/{group.total})
              </option>
            ))}
          </select>
          <select
            value={sortMode}
            onChange={(event) => setSortMode(event.target.value as FieldSortMode)}
            title={FIELD_SORT_OPTIONS.find((option) => option.value === sortMode)?.hint}
            className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-ink-dim outline-none"
          >
            {FIELD_SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <select
            value={name}
            onChange={(event) => setName(event.target.value as NameFilter)}
            className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-ink-dim outline-none"
          >
            <option value="all">전체 상호</option>
            <option value="with">상호 있음만</option>
            <option value="without">상호 없음만</option>
          </select>
          <select
            value={adjacent ?? "all"}
            onChange={(event) => setAdjacent(parseAdjacentFilter(event.target.value))}
            title="인접 필지의 지목·거리·면적으로 좁혀 봅니다 — 전(밭) 인접 / 경계 10m 이내 / 대규모 1,000㎡↑"
            className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-ink-dim outline-none"
          >
            <option value="all">전체 인접</option>
            {ADJACENT_FILTER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setVehicleHighOnly((prev) => !prev)}
            title="카페·음식점·마트·물류처럼 차량이 몰리는 업종만 모아 봅니다"
            className={`rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors ${
              vehicleHighOnly
                ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                : "border-line text-ink-dim hover:bg-white/5 hover:text-ink"
            }`}
          >
            🚗 차량유입 높음만 <span className="text-[10.5px] opacity-70">{vehicleHighCount}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setVisitOnly(false);
              setUnvisitedOnly((prev) => !prev);
            }}
            title="아직 현장에 가지 않은 후보만 봅니다 (체크만 한 후보도 미확인에 포함)"
            className={`rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors ${
              unvisitedOnly
                ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                : "border-line text-ink-dim hover:bg-white/5 hover:text-ink"
            }`}
          >
            🎯 미확인만
          </button>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="상호 · 주소 · PNU 검색"
            className="w-48 rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-ink outline-none placeholder:text-ink-faint focus:border-emerald-500/40"
          />
          <button
            type="button"
            onClick={() => void download("csv")}
            disabled={downloading !== null || filtered.length === 0}
            title={recordCount > 0 ? `지금 필터의 후보와 현장 기록 ${recordCount}건을 함께 담습니다` : "지금 필터의 후보 목록"}
            className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-[12px] font-medium text-ink-dim hover:bg-white/5 hover:text-ink disabled:opacity-50"
          >
            {downloading === "csv" ? <Spinner size={12} /> : "⤓"} CSV
          </button>
          <button
            type="button"
            onClick={() => void download("md")}
            disabled={downloading !== null || filtered.length === 0}
            title={recordCount > 0 ? `지금 필터의 후보와 현장 기록 ${recordCount}건을 함께 담습니다` : "지금 필터의 후보 목록"}
            className="inline-flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-[12px] font-medium text-ink-dim hover:bg-white/5 hover:text-ink disabled:opacity-50"
          >
            {downloading === "md" ? <Spinner size={12} /> : "⤓"} Markdown
          </button>
          <button
            type="button"
            onClick={() => void copyMarkdown()}
            disabled={filtered.length === 0}
            className="rounded-lg border border-line px-3 py-1.5 text-[12px] font-medium text-ink-dim hover:bg-white/5 hover:text-ink disabled:opacity-50"
          >
            {copyState === "copied" ? "복사됨 ✓" : copyState === "error" ? "복사 실패" : "Markdown 복사"}
          </button>
          <button
            type="button"
            onClick={() => setPrintList(true)}
            disabled={filtered.length === 0}
            title={`지금 필터·동선·정렬 그대로 후보 ${filtered.length}건을 A4 점검표로 인쇄합니다 — 인쇄 대화상자에서 “PDF로 저장”을 고르면 PDF가 됩니다`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[12px] font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
          >
            🖨 목록 점검표 인쇄 / PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            title="지금 화면의 표를 그대로 인쇄합니다(브라우저 인쇄 설정에 따라 여러 장)"
            className="rounded-lg border border-line px-3 py-1.5 text-[12px] font-medium text-ink-dim hover:bg-white/5 hover:text-ink"
          >
            표 그대로 인쇄
          </button>
          <FieldNotesBackup compact />
        </div>
      </div>

      {dataMode === "mock" ? (
        <div className="panel flex items-start gap-3 border-amber-500/25 bg-amber-500/[0.04] px-4 py-3 no-print">
          <span className="mt-0.5 text-amber-300">⚠</span>
          <p className="text-[12px] leading-relaxed text-amber-200/80">
            이 리포트는 <b className="text-amber-200">테스트 목업 실행</b> 결과입니다. 운영 경로에서는 목업을 만들지 않습니다.
          </p>
        </div>
      ) : null}
      {landStatus === "unconfigured" ? (
        <div className="panel flex items-start gap-3 border-sky-500/25 bg-sky-500/[0.04] px-4 py-3 no-print">
          <span className="mt-0.5 text-sky-300">ⓘ</span>
          <p className="text-[12px] leading-relaxed text-sky-200/80">
            인접 농지 소스가 연동되지 않아 <b className="text-sky-200">일부 후보의 인접 농지가 미조회</b>{" "}
            상태입니다. 해당 후보는 인접 농지 항목이 0점 처리되어 있으며 가짜 필지는 포함되어 있지 않습니다.
          </p>
        </div>
      ) : null}

      <div className="panel print-plain overflow-hidden">
        <div className="border-b border-line-soft px-5 py-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-ink">농지법 위반 포상 대상 후보 리포트</h2>
              <p className="mt-1 text-[11.5px] text-ink-faint">
                생성 {formatDateTime(generatedAt)} · 후보 {filtered.length}건 · 인접 필지 {totalFarmland}건
              </p>
              {fieldProgressSummary ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <span className="text-[10.5px] font-medium text-ink-faint">현장 확인</span>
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
                    <span className="text-[9.5px] text-ink-faint">방문 기록은 이 브라우저에만 저장됩니다</span>
                  ) : null}
                </div>
              ) : null}
              <p className="mt-0.5 text-[10.5px] text-ink-faint">{PRIORITY_GROUP_ORDER_NOTE}</p>
            </div>
            <div className="text-[11px] text-ink-faint">
              {filterLabels.length > 0 ? filterLabels.join(" · ") : "전체 등급 · 전체 지역"}
              <div className="mt-0.5 text-[10.5px]">
                현재 화면의 필터가 그대로 CSV·Markdown에 들어갑니다
              </div>
              {recordCount > 0 ? (
                <div className="mt-0.5 text-[10.5px] text-sky-300/80">
                  현장 기록 {recordCount}건(방문일·주차·체크·사진 장수·메모)도 함께 담깁니다 — 사진 원본은 제외
                </div>
              ) : null}
              <div className="mt-0.5 text-[10.5px] text-ink-faint">
                목록 점검표: {sheetSummary}
                {sheetTownSummary ? ` · ${sheetTownSummary}` : ""}
                {sheetTownSummary ? " — 인쇄물은 읍면마다 묶음 머리글이 붙습니다" : ""}
              </div>
              {downloadNote ? <div className="mt-0.5 text-[10.5px] text-amber-300/90">{downloadNote}</div> : null}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-3 py-20 text-sm text-ink-dim">
            <Spinner /> 불러오는 중입니다
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="리포트로 만들 후보가 없습니다"
            description="대시보드에서 파이프라인을 먼저 실행하면 수집된 후보가 이 표에 나타납니다."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1200px] border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-line bg-white/[0.02] text-[10.5px] text-ink-faint">
                  <th className="px-3 py-2.5 text-left font-medium">#</th>
                  <th className="px-2 py-2.5 text-left font-medium">등급</th>
                  <th className="px-2 py-2.5 text-right font-medium">점수</th>
                  <th className="px-3 py-2.5 text-left font-medium">시군구</th>
                  <th className="px-2 py-2.5 text-left font-medium">법정동</th>
                  <th className="px-2 py-2.5 text-left font-medium">지번</th>
                  <th className="px-3 py-2.5 text-left font-medium">상호 (지도 우선)</th>
                  <th className="px-2 py-2.5 text-left font-medium">용도</th>
                  <th className="px-2 py-2.5 text-right font-medium">대지(㎡)</th>
                  <th className="px-2 py-2.5 text-right font-medium">대지(평)</th>
                  <th className="px-2 py-2.5 text-right font-medium">연면적(㎡)</th>
                  <th className="px-3 py-2.5 text-center font-medium">인접(전/답/과)</th>
                  <th className="px-2 py-2.5 text-center font-medium">지도</th>
                  <th className="px-2 py-2.5 text-left font-medium" title={PRIORITY_GROUP_ORDER_NOTE}>
                    차량 유입
                  </th>
                  <th className="px-2 py-2.5 text-left font-medium">PNU</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((candidate, index) => (
                  <tr
                    key={candidate.id}
                    onClick={() => setSelected(candidate)}
                    className="cursor-pointer border-b border-line-soft last:border-0 hover:bg-white/[0.03]"
                  >
                    <td className="mono px-3 py-2.5 text-ink-faint">{index + 1}</td>
                    <td className="px-2 py-2.5">
                      <GradeBadge grade={candidate.score.grade} />
                    </td>
                    <td className="mono px-2 py-2.5 text-right font-semibold text-ink">{candidate.score.score}</td>
                    <td className="px-3 py-2.5 text-ink-dim">{candidate.sigunguName}</td>
                    <td className="px-2 py-2.5 text-ink-dim">{candidate.legalDongName}</td>
                    <td className="mono px-2 py-2.5 text-ink">
                      {(() => {
                        const links = candidateMapLinks(candidate, { name: resolveDisplayName(candidate).name });
                        return (
                          <div className="flex flex-col items-start gap-0.5">
                            <a
                              href={links.mapUrl ?? "#"}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(event) => event.stopPropagation()}
                              className="hover:text-emerald-300 hover:underline"
                              title="카카오맵에서 위치 보기"
                            >
                              {candidate.jibun}
                            </a>
                            {links.roadviewUrl ? (
                              <a
                                href={links.roadviewUrl}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(event) => event.stopPropagation()}
                                className="text-[10px] font-sans text-ink-faint hover:text-emerald-300 hover:underline"
                                title={links.roadviewBasis ? `${links.roadviewBasis}에서 카카오맵 로드뷰 열기` : "카카오맵 로드뷰 열기"}
                              >
                                로드뷰
                                <span className="text-[9px]">
                                  {links.roadviewSource === "nearestFarmland" ? " · 인접 필지" : " · 후보 지점"}
                                </span>
                              </a>
                            ) : null}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="max-w-[200px] px-3 py-2.5">
                      {(() => {
                        const display = resolveDisplayName(candidate);
                        return (
                          <>
                            <div
                              className={`truncate ${
                                display.source === "poi"
                                  ? "font-semibold text-emerald-200"
                                  : display.source === "none"
                                    ? "text-ink-faint"
                                    : "text-ink"
                              }`}
                              title={display.source === "poi" ? "지도 POI에서 확인된 상호" : undefined}
                            >
                              {display.name}
                              {display.source === "poi" ? (
                                <span className="ml-1 text-[9.5px] font-medium text-emerald-300/80">지도</span>
                              ) : null}
                            </div>
                            <div className="truncate text-[10.5px] text-ink-faint">
                              {display.source === "poi" ? "인허가 상호 없음 · " : ""}
                              {display.source === "permit" && display.poiName && display.poiName !== display.name
                                ? `지도: ${display.poiName} · `
                                : ""}
                              {candidate.address}
                            </div>
                            {(() => {
                              const badge = visitBadgeOf(fieldNotes[candidate.id]);
                              if (!badge) return null;
                              return (
                                <div className="mt-1">
                                  <span
                                    className={`inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] font-medium ${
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
                    <td className="px-2 py-2.5 text-ink-dim">
                      {candidate.detailUseName ?? candidate.mainUseName.replace("제1종", "1종").replace("제2종", "2종")}
                    </td>
                    <td className="mono px-2 py-2.5 text-right text-ink-dim">{formatNumber(candidate.platAreaM2, 1)}</td>
                    <td className="mono px-2 py-2.5 text-right text-ink-dim">{formatNumber(candidate.platAreaPyeong, 1)}</td>
                    <td className="mono px-2 py-2.5 text-right text-ink-dim">{formatNumber(candidate.totalFloorAreaM2, 1)}</td>
                    <td className="mono px-3 py-2.5 text-center text-ink-dim">
                      {candidate.farmlandStats.total > 0
                        ? `${candidate.farmlandStats.jeon}/${candidate.farmlandStats.dap}/${candidate.farmlandStats.gwa}`
                        : "-"}
                    </td>
                    <td className="px-2 py-2.5 text-center">
                      <StatusBadge status={candidate.poi.status} />
                    </td>
                    <td className="px-2 py-2.5">
                      {(() => {
                        const vehicle = vehicleProfileOf(candidate);
                        return (
                          <VehicleBadge
                            tier={vehicle.tier}
                            sector={vehicle.sector}
                            compact
                            title={`${priorityReasonOf(candidate)}${
                              vehicle.evidence ? ` · 근거: ${vehicle.evidence}` : ""
                            }`}
                          />
                        );
                      })()}
                    </td>
                    <td className="mono px-2 py-2.5 text-[10.5px] text-ink-faint">{candidate.pnu ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-line-soft px-5 py-4 text-[10.5px] leading-relaxed text-ink-faint">
          본 리포트는 공개 데이터(건축인허가·건축물대장·{parcelSource?.kind === "farmmap" ? "팜맵 판독" : "연속지적도"}·지도
          POI) 교차 분석 결과로 위반 여부를 확정하지 않습니다.
          {parcelSource?.kind === "farmmap"
            ? " 인접 농지는 팜맵 판독(2020~2022년 항공영상 기준 경작 판독)이며 지적공부상 지목이 아닙니다."
            : ""}
          상호는 인허가 상호를 우선 쓰되, 인허가 상호가 없으면 지도 POI에서 확인된 상호를 대신 표시합니다(지도 상호 표시).
          지도 검증이 &lsquo;{DATA_STATUS_LABEL.manual_needed}&rsquo;인 후보는 지도 미등록 사업장일 수 있어 현장 확인이 필요합니다
          &mdash; 정렬에서는 차량유입이 높은 검증 업종 다음, 수동 확인 단계(③)로 묶어 뒤에 배치합니다.
          신고 전 관할 시군구청 농지 담당 부서에서 지목·이용 현황을 확인하세요.
        </div>
      </div>

      <FieldListPrintSheet
        open={printList}
        rows={sheetRows}
        filterLabels={filterLabels}
        generatedAt={generatedAt}
        onDone={closePrintList}
      />

      <CandidateDrawer candidate={selected} onClose={() => setSelected(null)} navigation={drawerNavigation} />
    </div>
  );
}
