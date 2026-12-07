"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Candidate } from "@/lib/types";
import { GradeBadge, Progress, SectionLabel, StatusBadge, VehicleBadge } from "./ui";
import { DATA_STATUS_LABEL, GRADE_LABEL, LAND_SOURCE_LABEL, M2_PER_PYEONG } from "@/lib/constants";
import { resolveDisplayName } from "@/lib/display-name";
import { floorTextOf, formatDateTime, formatNumber } from "@/lib/format";
import { candidateMapLinks, parcelMapLinks } from "@/lib/map-links";
import { candidateCoordinate, coordPointText, coordSourceText } from "@/lib/coords";
import { EPEOPLE_URL, buildFieldReport } from "@/lib/field-report";
import { siteAnalysisOf } from "@/lib/site-analysis";
import { regionContactNote } from "@/lib/region-contacts";
import { FieldPrintSheet } from "./FieldPrintSheet";
import {
  FIELD_NOTES_EVENT,
  applyFieldNoteToMarkdown,
  emptyFieldNote,
  fieldNoteSummary,
  fieldNoteUpdatedText,
  getFieldNote,
  kstDateString,
  patchFieldNote,
  readFieldNotes,
  setFieldNote,
  toggleFieldNoteCheck,
  writeFieldNotes,
  type FieldNote,
  type FieldNotes,
} from "@/lib/field-notes";
import { PRIORITY_GROUP_LABEL, priorityGroupOf, priorityIndexOf, priorityReasonOf, vehicleProfileOf } from "@/lib/priority";

export function CandidateDrawer({ candidate, onClose }: { candidate: Candidate | null; onClose: () => void }) {
  /** 후보 ID별 현장 방문 기록 (체크·방문일·주차·메모) — 브라우저 localStorage에 자동 저장 */
  const [notes, setNotes] = useState<FieldNotes>({});
  const [notesReady, setNotesReady] = useState(false);
  const [storageBlocked, setStorageBlocked] = useState(false);
  const [showDraft, setShowDraft] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

  // 처음 열 때 저장된 기록을 읽는다 (서버 렌더 단계에서는 localStorage 접근 없음)
  useEffect(() => {
    setNotes(readFieldNotes());
    setNotesReady(true);
  }, []);

  // 다른 화면(목록 상단의 ‘기록 가져오기’)이 저장소를 바꾸면 이 패널도 다시 읽는다.
  useEffect(() => {
    const handler = () => setNotes(readFieldNotes());
    window.addEventListener(FIELD_NOTES_EVENT, handler);
    return () => window.removeEventListener(FIELD_NOTES_EVENT, handler);
  }, []);

  // 바뀐 기록을 즉시 저장한다 (서버 왕복·과금 없음)
  useEffect(() => {
    if (!notesReady) return;
    setStorageBlocked(!writeFieldNotes(notes));
  }, [notes, notesReady]);

  useEffect(() => {
    setShowDraft(false);
    setCopyState("idle");
  }, [candidate?.id]);

  useEffect(() => {
    if (!candidate) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    document.body.style.overflow = "hidden";
    // 인쇄(Ctrl+P)를 누르면 모달 대신 이 후보의 현장 확인 문서가 출력되게 한다.
    document.body.classList.add("nongji-print-field");
    return () => {
      document.removeEventListener("keydown", handler);
      document.body.style.overflow = "";
      document.body.classList.remove("nongji-print-field");
    };
  }, [candidate, onClose]);

  if (!candidate) return null;

  const density = candidate.platAreaM2 > 0 ? candidate.totalFloorAreaM2 / candidate.platAreaM2 : 0;
  const display = resolveDisplayName(candidate);
  const vehicle = vehicleProfileOf(candidate);
  const group = priorityGroupOf(candidate);
  const links = candidateMapLinks(candidate, { name: display.name });
  const coordinate = candidateCoordinate(candidate);
  const fieldReport = buildFieldReport(candidate);
  const site = siteAnalysisOf(candidate);
  const note = getFieldNote(notes, candidate.id);
  const checkTotal = fieldReport.checklist.length;
  const noteSummary = fieldNoteSummary(note, checkTotal);
  const noteSavedAt = fieldNoteUpdatedText(note);

  const updateNote = (updater: (current: FieldNote) => FieldNote) => {
    setNotes((prev) => setFieldNote(prev, candidate.id, updater(getFieldNote(prev, candidate.id))));
  };

  const toggleCheck = (key: string) => updateNote((current) => toggleFieldNoteCheck(current, key));

  const resetNote = () => {
    const confirmed =
      typeof window === "undefined" || window.confirm("이 후보의 체크·방문 기록을 지울까요? (다른 후보 기록은 그대로)");
    if (!confirmed) return;
    setNotes((prev) => setFieldNote(prev, candidate.id, emptyFieldNote()));
  };

  const reportMarkdown = () => applyFieldNoteToMarkdown(fieldReport.markdown, fieldReport.checklist, note);

  const copyFieldReport = async () => {
    try {
      await navigator.clipboard.writeText(reportMarkdown());
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 2200);
    } catch {
      setCopyState("error");
    }
  };

  const downloadFieldReport = () => {
    const blob = new Blob([reportMarkdown()], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fieldReport.fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="닫기"
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />
      <aside className="animate-in relative flex h-full w-full max-w-[600px] flex-col overflow-y-auto border-l border-line bg-panel">
        <div className="sticky top-0 z-10 border-b border-line-soft bg-panel/95 px-6 py-5 backdrop-blur">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <GradeBadge grade={candidate.score.grade} />
                <span className="mono text-[11px] text-ink-faint">{candidate.pnu ?? "PNU 미확인"}</span>
              </div>
              <h2 className="mt-2 text-lg font-semibold text-ink">{display.name}</h2>
              {display.source === "poi" ? (
                <p className="mt-0.5 text-[11px] text-emerald-300">
                  지도 POI에서 확인된 상호 · 인허가 상호 없음
                </p>
              ) : display.source === "permit" && display.poiName && display.poiName !== display.name ? (
                <p className="mt-0.5 text-[11px] text-ink-faint">지도 장소명: {display.poiName}</p>
              ) : null}
              <p className="mt-0.5 text-[12px] text-ink-dim">{candidate.address}</p>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="mono text-2xl font-semibold text-ink">{candidate.score.score}</div>
                <div className="text-[10px] text-ink-faint">종합 점수</div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink-dim hover:bg-white/5 hover:text-ink"
              >
                닫기
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-7 px-6 py-6">
          <section>
            <SectionLabel>기본 정보</SectionLabel>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-[12.5px]">
              <div>
                <dt className="text-ink-faint">시군구</dt>
                <dd className="mt-0.5 text-ink">
                  {candidate.sigunguName} {candidate.legalDongName}
                </dd>
              </div>
              <div>
                <dt className="text-ink-faint">지번</dt>
                <dd className="mono mt-0.5 text-ink">{candidate.jibun}</dd>
              </div>
              <div>
                <dt className="text-ink-faint">용도</dt>
                <dd className="mt-0.5 text-ink">
                  {candidate.mainUseName}
                  {candidate.detailUseName ? ` · ${candidate.detailUseName}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-ink-faint">인허가</dt>
                <dd className="mt-0.5 text-ink">
                  {candidate.permitType} · {candidate.permitDate}
                </dd>
              </div>
              <div>
                <dt className="text-ink-faint">대지면적</dt>
                <dd className="mono mt-0.5 text-ink">
                  {formatNumber(candidate.platAreaM2, 1)}㎡ ({formatNumber(candidate.platAreaPyeong, 1)}평)
                </dd>
              </div>
              <div>
                <dt className="text-ink-faint">연면적</dt>
                <dd className="mono mt-0.5 text-ink">
                  {formatNumber(candidate.totalFloorAreaM2, 1)}㎡ · {density.toFixed(2)}배
                </dd>
              </div>
              <div>
                <dt className="text-ink-faint">건축면적</dt>
                <dd className="mono mt-0.5 text-ink">{formatNumber(candidate.buildingAreaM2, 1)}㎡</dd>
              </div>
              <div>
                <dt className="text-ink-faint">건폐율</dt>
                <dd className="mono mt-0.5 text-ink">
                  {site.valid ? `${site.coveragePercent}%` : "-"}
                  {site.levelLabel ? <span className="ml-1 font-sans text-[11px] text-ink-faint">{site.levelLabel}</span> : null}
                </dd>
              </div>
              <div>
                <dt className="text-ink-faint">대지 여유 · 주차</dt>
                <dd className="mono mt-0.5 text-ink">
                  {site.valid ? (
                    <>
                      {formatNumber(site.openAreaM2, 1)}㎡ · 약 {site.cars}대
                    </>
                  ) : (
                    "-"
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-ink-faint">층수</dt>
                <dd className="mono mt-0.5 text-ink">{floorTextOf(candidate.floorCount) ?? "-"}</dd>
              </div>
              <div>
                <dt className="text-ink-faint">좌표</dt>
                <dd className="mono mt-0.5 text-ink">
                  {coordinate ? coordPointText(coordinate) : "-"}
                  <span className="ml-1 font-sans text-[11px] text-ink-faint">
                    {coordinate ? coordSourceText(coordinate.coordSource, coordinate.coordPrecision) : "좌표 미저장"}
                  </span>
                </dd>
              </div>
            </dl>
          </section>

          <section>
            <div className="flex items-center justify-between">
              <SectionLabel>현장 확인 우선순위</SectionLabel>
              <VehicleBadge tier={vehicle.tier} sector={vehicle.sector} />
            </div>
            <div className="panel-soft mt-3 space-y-2 px-3.5 py-3 text-[12px]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-ink-dim">정렬 단계</span>
                <span className="font-medium text-ink">{PRIORITY_GROUP_LABEL[group]}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-ink-dim">차량 유입 업종</span>
                <span className="text-right text-ink">
                  {vehicle.sector ?? "업종 문구 없음"}
                  {group === 2 ? <span className="text-ink-faint"> (가중 없음)</span> : ` (가중 +${vehicle.weight})`}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-ink-dim">정렬 지수</span>
                <span className="mono text-ink">
                  {candidate.score.score} + {group === 2 ? 0 : vehicle.weight} = {priorityIndexOf(candidate)}
                </span>
              </div>
              {vehicle.evidence ? (
                <p className="border-t border-line-soft pt-2 text-[11px] leading-relaxed text-ink-faint">
                  판정 근거: {vehicle.evidence}
                </p>
              ) : null}
              <p className="text-[11px] leading-relaxed text-ink-faint">{priorityReasonOf(candidate)}</p>
              {group === 2 ? (
                <p className="text-[11px] leading-relaxed text-amber-200/70">
                  지도에서 실영업이 확인되지 않아 기본 정렬에서 뒤로 밀립니다(현장 확인 필요).
                </p>
              ) : null}
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between">
              <SectionLabel>점수 산출 근거</SectionLabel>
              <span className="text-[11px] text-ink-faint">
                {GRADE_LABEL[candidate.score.grade]} · {candidate.score.score}/100
              </span>
            </div>
            {site.valid ? (
              <p className="mt-2 rounded-lg border border-line-soft bg-canvas/40 px-3 py-2 text-[11px] leading-relaxed text-ink-faint">
                대지 여유: {site.basis}
                <br />
                {site.parkingNote}
              </p>
            ) : null}
            <div className="mt-3 space-y-3">
              {candidate.score.factors.map((factor) => (
                <div key={factor.key} className="panel-soft px-3.5 py-3">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-medium text-ink">{factor.label}</span>
                    <span className="mono text-ink-dim">
                      {factor.points}
                      <span className="text-ink-faint">/{factor.maxPoints}</span>
                    </span>
                  </div>
                  <div className="mt-2">
                    <Progress value={factor.points} max={factor.maxPoints} />
                  </div>
                  <p className="mt-1.5 text-[11px] text-ink-faint">{factor.detail}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-ink-faint">
              {(candidate.score.version ?? 1) >= 2
                ? "산식 v2 · 지도 매칭 20 · 연면적 밀도 20 · 인접 필지 25 · 전 포함 20 · 대지 여유(건폐율) 15 = 100점"
                : "이 후보는 산식 v1로 저장된 점수입니다 — 재수집·재계산하면 대지 여유(건폐율)가 반영된 v2로 갱신됩니다."}
            </p>
          </section>

          <section>
            <div className="flex items-center justify-between">
              <SectionLabel>지도 실영업 검증</SectionLabel>
              <StatusBadge status={candidate.poi.status} />
            </div>
            <div className="mt-3 space-y-2">
              {candidate.poi.providers.length === 0 ? (
                <p className="text-[12px] text-ink-faint">조회된 제공자가 없습니다.</p>
              ) : (
                candidate.poi.providers.map((provider) => (
                  <div
                    key={`${provider.provider}-${provider.checkedAt}`}
                    className="panel-soft flex items-start justify-between gap-3 px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] font-medium uppercase text-ink-dim">{provider.provider}</span>
                        <StatusBadge status={provider.status} />
                      </div>
                      <div className="mt-1 truncate text-[12px] text-ink">
                        {provider.matchedName ?? "일치 장소 없음"}
                      </div>
                      <div className="mt-0.5 text-[11px] text-ink-faint">
                        {provider.address ?? "-"}
                        {provider.message ? ` · ${provider.message}` : ""}
                      </div>
                    </div>
                    <div className="mono shrink-0 text-right text-[11px] text-ink-dim">
                      {provider.distanceM !== null ? `${provider.distanceM}m` : "-"}
                      <div className="text-ink-faint">
                        {provider.nameSimilarity !== null ? `${Math.round(provider.nameSimilarity * 100)}%` : ""}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between">
              <SectionLabel>인접 농지 (1:N)</SectionLabel>
              {candidate.landStatus && candidate.landStatus !== "verified" ? (
                <StatusBadge
                  status={candidate.landStatus}
                  label={
                    candidate.landStatus === "unconfigured"
                      ? "미조회"
                      : candidate.landStatus === "pending"
                        ? "수집 대기"
                        : undefined
                  }
                />
              ) : (
                <span className="text-[11px] text-ink-faint">
                  {candidate.farmlandStats.total}필지 · 전 {candidate.farmlandStats.jeon} · 답{" "}
                  {candidate.farmlandStats.dap} · 과 {candidate.farmlandStats.gwa}
                  {candidate.landSource ? ` · ${LAND_SOURCE_LABEL[candidate.landSource]}` : ""}
                </span>
              )}
            </div>
            {candidate.landStatus === "pending" ? (
              <p className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/[0.05] px-3 py-2.5 text-[11.5px] leading-relaxed text-amber-200/80">
                인접 농지: 아직 수집하지 않았습니다(수집 대기). 파이프라인 화면의 &lsquo;인접 농지 채우기&rsquo;를 실행하면
                이 후보의 인접 필지가 채워지고 점수가 다시 계산됩니다.
              </p>
            ) : candidate.landStatus && candidate.landStatus !== "verified" ? (
              <p className="mt-3 rounded-lg border border-line-soft bg-canvas/40 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink-faint">
                인접 농지: 조회하지 못했습니다({DATA_STATUS_LABEL[candidate.landStatus]}) — 가짜 필지를 만들지
                않았습니다. 건축인허가·카카오 실영업은 100% 실데이터입니다.
                {candidate.legacyMockParcels
                  ? ` (이전 목업 필지 ${candidate.legacyMockParcels}건은 표시하지 않습니다)`
                  : ""}
              </p>
            ) : candidate.farmlands.length === 0 ? (
              <p className="mt-3 text-[12px] text-ink-faint">설정 반경 내 전·답·과 필지가 없습니다.</p>
            ) : (
              <div className="mt-3">
                <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-dim">
                  <span>합계 {candidate.farmlandStats.total}필지</span>
                  <span className="mono">
                    {formatNumber(candidate.farmlandStats.areaM2, 1)}㎡ (
                    {formatNumber(candidate.farmlandStats.areaM2 / M2_PER_PYEONG, 1)}평)
                  </span>
                  {candidate.farmlandStats.nearestM !== null ? (
                    <span className="mono">최근접 {candidate.farmlandStats.nearestM}m</span>
                  ) : null}
                  {candidate.landSource ? <span>{LAND_SOURCE_LABEL[candidate.landSource]}</span> : null}
                </div>
                <div className="overflow-hidden rounded-xl border border-line-soft">
                  <table className="w-full text-[11.5px]">
                    <thead className="bg-white/[0.03] text-ink-faint">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">PNU</th>
                        <th className="px-3 py-2 text-left font-medium">지번</th>
                        <th className="px-3 py-2 text-center font-medium">지목</th>
                        <th className="px-3 py-2 text-right font-medium">면적(㎡)</th>
                        <th className="px-3 py-2 text-right font-medium">거리</th>
                        <th className="px-3 py-2 text-center font-medium">지도</th>
                      </tr>
                    </thead>
                    <tbody>
                      {candidate.farmlands.map((parcel) => {
                        const parcelLinks = parcelMapLinks(parcel, { sigunguName: candidate.sigunguName });
                        return (
                          <tr key={parcel.pnu} className="border-t border-line-soft">
                            <td className="mono px-3 py-2 text-ink-dim">{parcel.pnu}</td>
                            <td className="px-3 py-2 text-ink">
                              {parcel.legalDongName} {parcel.jibun}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
                                  parcel.jimok === "전"
                                    ? "bg-rose-500/10 text-rose-300"
                                    : parcel.jimok === "답"
                                      ? "bg-sky-500/10 text-sky-300"
                                      : "bg-violet-500/10 text-violet-300"
                                }`}
                              >
                                {parcel.jimok}
                              </span>
                            </td>
                            <td className="mono px-3 py-2 text-right text-ink-dim">
                              {formatNumber(parcel.areaM2, 1)}
                            </td>
                            <td className="mono px-3 py-2 text-right text-ink-dim">{parcel.distanceM}m</td>
                            <td className="px-3 py-2 text-center text-[10.5px]">
                              {parcelLinks.mapUrl ? (
                                <a
                                  href={parcelLinks.mapUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-ink-faint hover:text-emerald-300 hover:underline"
                                  title="카카오맵에서 이 필지 보기"
                                >
                                  지도
                                </a>
                              ) : (
                                <span className="text-ink-faint">-</span>
                              )}
                              {parcelLinks.roadviewUrl ? (
                                <a
                                  href={parcelLinks.roadviewUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="ml-1 text-ink-faint hover:text-emerald-300 hover:underline"
                                  title="카카오맵 로드뷰로 이 필지 보기"
                                >
                                  로드뷰
                                </a>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p className="border-t border-line-soft px-3 py-2 text-[10.5px] text-ink-faint">
                    {candidate.landSource === "farmmap"
                      ? "출처: 팜맵 판독 — 2020~2022년 항공영상 기준 경작 판독값이며 지적공부상 지목이 아닙니다. 거리는 건물 필지 경계에서 이웃 필지 경계까지입니다."
                      : "출처: 연속지적도 — 거리는 필지 중심까지입니다."}
                  </p>
                </div>
              </div>
            )}
          </section>

          <section>
            <div className="flex items-center justify-between">
              <SectionLabel>현장 확인 체크리스트 · 민원 초안</SectionLabel>
              <span className="mono text-[11px] text-ink-faint">
                체크 {note.checkedKeys.length}/{checkTotal}
              </span>
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-ink-faint">{fieldReport.visitTip}</p>

            <div className="panel-soft mt-3 space-y-2.5 px-3.5 py-3 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-ink">현장 방문 기록</span>
                <span className="text-[10.5px] text-ink-faint">
                  {storageBlocked ? "저장 차단됨 — 브라우저 저장 공간을 확인" : "이 브라우저에 자동 저장"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={`visit-date-${candidate.id}`} className="w-24 shrink-0 text-ink-dim">
                  방문일
                </label>
                <input
                  id={`visit-date-${candidate.id}`}
                  type="date"
                  value={note.visitDate ?? ""}
                  onChange={(event) =>
                    updateNote((current) => patchFieldNote(current, { visitDate: event.target.value || null }))
                  }
                  className="rounded-md border border-line bg-canvas px-2 py-1 text-[12px] text-ink"
                />
                <button
                  type="button"
                  onClick={() => updateNote((current) => patchFieldNote(current, { visitDate: kstDateString() }))}
                  className="rounded-md border border-line px-2 py-1 text-[11px] text-ink-dim hover:bg-white/5 hover:text-ink"
                >
                  오늘
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={`parking-count-${candidate.id}`} className="w-24 shrink-0 text-ink-dim">
                  동시 주차 대수
                </label>
                <input
                  id={`parking-count-${candidate.id}`}
                  type="text"
                  inputMode="numeric"
                  value={note.parkingCount ?? ""}
                  placeholder="예: 5"
                  onChange={(event) =>
                    updateNote((current) => patchFieldNote(current, { parkingCount: event.target.value || null }))
                  }
                  className="mono w-20 rounded-md border border-line bg-canvas px-2 py-1 text-[12px] text-ink"
                />
                <span className="text-[10.5px] text-ink-faint">현장에서 센 차량 수 (기준값과 비교)</span>
              </div>
              <div className="flex items-start gap-2">
                <label htmlFor={`memo-${candidate.id}`} className="w-24 shrink-0 pt-1 text-ink-dim">
                  현장 메모
                </label>
                <textarea
                  id={`memo-${candidate.id}`}
                  rows={3}
                  value={note.memo ?? ""}
                  placeholder="건물주·직원 설명, 야적물 종류, 사진 번호 등"
                  onChange={(event) =>
                    updateNote((current) => patchFieldNote(current, { memo: event.target.value || null }))
                  }
                  className="min-h-[64px] flex-1 rounded-md border border-line bg-canvas px-2 py-1.5 text-[12px] leading-relaxed text-ink"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-2">
                <span className="mono text-[10.5px] leading-relaxed text-ink-faint">
                  {noteSummary}
                  {noteSavedAt ? ` · 저장 ${noteSavedAt}` : ""}
                </span>
                <button
                  type="button"
                  onClick={resetNote}
                  className="rounded-md border border-line px-2 py-0.5 text-[10.5px] text-ink-faint hover:bg-white/5 hover:text-rose-300"
                >
                  기록 지우기
                </button>
              </div>
            </div>
            <div className="mt-3 space-y-4">
              {fieldReport.checklistGroups.map((entry) => (
                <div key={entry.group}>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-dim">
                    {entry.group}
                  </div>
                  <ul className="space-y-1.5">
                    {entry.items.map((item) => {
                      const isChecked = note.checkedKeys.includes(item.key);
                      return (
                        <li key={item.key} className="panel-soft px-3 py-2">
                          <label className="flex cursor-pointer items-start gap-2 text-[12px] leading-snug">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleCheck(item.key)}
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-emerald-500"
                            />
                            <span className={isChecked ? "text-ink-faint line-through" : "text-ink"}>{item.label}</span>
                          </label>
                          {item.hint ? (
                            <p className="mt-1 pl-5 text-[10.5px] leading-relaxed text-ink-faint">{item.hint}</p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-[12px] font-semibold text-sky-300 hover:bg-sky-500/20"
                title="인쇄 대화상자에서 ‘PDF로 저장’을 고르면 PDF 파일이 됩니다"
              >
                🖨 인쇄 / PDF 저장
              </button>
              <button
                type="button"
                onClick={() => setShowDraft((prev) => !prev)}
                className="rounded-lg border border-line px-3 py-1.5 text-[12px] font-medium text-ink-dim hover:bg-white/5 hover:text-ink"
              >
                {showDraft ? "민원 초안 접기" : "민원 초안 미리보기"}
              </button>
              <button
                type="button"
                onClick={() => void copyFieldReport()}
                className="rounded-lg border border-line px-3 py-1.5 text-[12px] font-medium text-ink-dim hover:bg-white/5 hover:text-ink"
              >
                {copyState === "copied" ? "복사됨 ✓" : copyState === "error" ? "복사 실패" : "체크리스트+초안 복사"}
              </button>
              <button
                type="button"
                onClick={downloadFieldReport}
                className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[12px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
              >
                ⤓ .md 저장
              </button>
            </div>

            <p className="mt-2 text-[10.5px] leading-relaxed text-ink-faint">
              인쇄·PDF에는 이 후보의 대상 요약·현장 방문 기록·체크리스트·민원 초안이 한 문서로 들어갑니다.
              목록 상단의 <b className="text-ink-dim">⤓ 기록 백업</b>으로 JSON을 저장해 두면 브라우저를 지워도
              현장 기록을 되살릴 수 있습니다.
            </p>

            {showDraft ? (
              <div className="mt-3 overflow-hidden rounded-xl border border-line-soft bg-canvas/40">
                <div className="border-b border-line-soft px-3 py-2 text-[11px] text-ink-faint">
                  수신: {fieldReport.draft.agency} · 제목: {fieldReport.draft.title} · 제출:{" "}
                  <a
                    href={EPEOPLE_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="text-emerald-300 hover:underline"
                  >
                    국민신문고
                  </a>
                  {regionContactNote(fieldReport.draft.contact) ? (
                    <div className="mt-1 text-[10.5px] leading-relaxed text-ink-faint">
                      {regionContactNote(fieldReport.draft.contact)}
                    </div>
                  ) : null}
                </div>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap px-3 py-2.5 text-[11px] leading-relaxed text-ink-dim">
                  {fieldReport.draft.body}
                </pre>
              </div>
            ) : null}
            <p className="mt-2 text-[10.5px] leading-relaxed text-ink-faint">
              위반을 단정하지 않는 확인 요청 톤으로 작성됩니다. 신고자 인적사항은 초안에 넣지 않습니다.
            </p>
          </section>

          <section className="panel-soft px-4 py-3 text-[11px] text-ink-faint">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                원천 상태: <b className="text-ink-dim">{DATA_STATUS_LABEL[candidate.sourceStatus]}</b>
              </span>
              <span>
                최초 수집: <b className="text-ink-dim">{formatDateTime(candidate.firstSeenAt)}</b>
              </span>
              <span>
                최근 수집: <b className="text-ink-dim">{formatDateTime(candidate.lastSeenAt)}</b>
              </span>
              <span>
                누적: <b className="text-ink-dim">{candidate.seenCount}회</b>
              </span>
            </div>
          </section>

          <div className="space-y-2 pb-4">
            <div className="flex gap-2">
              <a
                href={links.mapUrl ?? "#"}
                target="_blank"
                rel="noreferrer"
                className="flex-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-center text-[12px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
              >
                카카오맵 위치
              </a>
              {links.roadviewUrl ? (
                <a
                  href={links.roadviewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-center text-[12px] font-semibold text-sky-300 hover:bg-sky-500/20"
                >
                  로드뷰
                </a>
              ) : null}
            </div>
            <div className="flex gap-2">
              <Link
                href="/reports"
                className="flex-1 rounded-lg border border-line px-3 py-2 text-center text-[12px] font-medium text-ink-dim hover:bg-white/5 hover:text-ink"
              >
                리포트에서 보기
              </Link>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  candidate.address || `${candidate.sigunguName} ${candidate.legalDongName} ${candidate.jibun}`,
                )}`}
                target="_blank"
                rel="noreferrer"
                className="flex-1 rounded-lg border border-line px-3 py-2 text-center text-[12px] font-medium text-ink-dim hover:bg-white/5 hover:text-ink"
              >
                구글 지도
              </a>
            </div>
            {links.roadviewUrl && links.roadviewBasis ? (
              <p className="text-[10.5px] leading-relaxed text-ink-faint">
                로드뷰 기준: {links.roadviewBasis}
                {links.roadviewSource === "nearestFarmland"
                  ? " — 후보 자체 좌표가 없어 경계에 맞닿은 인접 필지 지점에서 열립니다."
                  : ""}
              </p>
            ) : null}
          </div>
        </div>
      </aside>
      <FieldPrintSheet candidate={candidate} report={fieldReport} note={note} />
    </div>
  );
}
