/**
 * 현장 확인 진행률 — 지금 화면에 보이는 후보 목록을 기준으로 방문·체크·사진 진행 상황을 한눈에 보여 준다.
 *
 * - 후보 행에 붙는 배지(`방문완료 2026-12-04 · 체크 5/17 · 사진 2장`)와
 *   목록·리포트 머리말의 진행 요약(`현장 확인 5/73건 (7%) · 기록 12건 · 사진 7장`)을 같은 규칙으로 만든다.
 * - 기록은 브라우저(`localStorage`)에만 있으므로 서버로 보내지 않고, 넘겨받은 후보 ID 목록과 기록만 센다.
 * - 서버 호출·과금 없음: 순수 함수만 둔다.
 */

import { FIELD_CHECK_ITEMS_COUNT } from "./field-report";
import {
  FIELD_COMPLAINT_STATUS_LABEL,
  complaintStatusOf,
  fieldNoteSummary,
  fieldNoteUpdatedText,
  fieldPhotosOf,
  hasVisitRecord,
  type FieldNote,
  type FieldNotes,
} from "./field-notes";

/** 배지에 쓰는 문구 묶음 */
export interface VisitBadge {
  /** 넓은 자리(리포트·툴팁) 표기 — `방문완료 2026-12-04 · 체크 5/17 · 사진 2장` */
  text: string;
  /** 좁은 표(목록 행) 표기 — `방문 12-04 · 5/17 · 📷2` */
  short: string;
  /** 방문 흔적이 있으면 `visited`, 체크만 했으면 `checked`, 민원 기록만 있으면 `complaint` */
  tone: "visited" | "checked" | "complaint";
  /** 마우스를 올렸을 때 보여 줄 전체 기록 요약 */
  title: string;
}

function totalOf(totalItems: number | undefined): number {
  return typeof totalItems === "number" && Number.isFinite(totalItems) && totalItems > 0
    ? Math.round(totalItems)
    : FIELD_CHECK_ITEMS_COUNT;
}

/** `2026-12-04` → `12-04` (좁은 표기). 형식이 다르면 그대로 둔다. */
function shortDate(visitDate: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(visitDate.trim());
  return match ? `${match[1]}-${match[2]}` : visitDate.trim();
}

/**
 * 후보 1건의 현장 기록을 행 배지로 만든다.
 * - 기록이 없으면 null (배지를 그리지 않는다)
 * - 방문일·주차·메모·사진이 있으면 `방문`으로, 체크만 했으면 `체크`로 구분한다
 * - 방문일이 없어도 주차·메모·사진만 있으면 지어내지 않고 `방문 기록`으로만 적는다
 */
export function visitBadgeOf(
  note:
    | (Pick<FieldNote, "checkedKeys" | "visitDate" | "parkingCount" | "memo" | "photos" | "updatedAt"> &
        Partial<Pick<FieldNote, "complaintStatus" | "complaintRegNo" | "complaintDate">>)
    | null
    | undefined,
  totalItems: number = FIELD_CHECK_ITEMS_COUNT,
): VisitBadge | null {
  if (!note) return null;
  const total = totalOf(totalItems);
  const checked = note.checkedKeys.length;
  const photos = fieldPhotosOf(note).length;
  const visited = hasVisitRecord(note);
  const complaint = complaintStatusOf(note);
  if (!visited && checked === 0 && complaint === "none") return null;

  const parts: string[] = [];
  let shortHead: string;
  if (visited) {
    const day = note.visitDate ? note.visitDate.trim() : "";
    parts.push(day ? `방문완료 ${day}` : "방문 기록");
    shortHead = day ? `방문 ${shortDate(day)}` : "방문";
  } else {
    shortHead = "";
  }
  if (checked > 0) parts.push(`체크 ${checked}/${total}`);
  if (photos > 0) parts.push(`사진 ${photos}장`);
  if (complaint !== "none") {
    const label = `민원 ${FIELD_COMPLAINT_STATUS_LABEL[complaint]}`;
    const day = note.complaintDate && /^\d{4}-\d{2}-\d{2}$/.test(note.complaintDate.trim()) ? note.complaintDate.trim() : "";
    parts.push(day ? `${label} ${day}` : label);
  }

  const shortParts: string[] = [];
  if (shortHead) shortParts.push(shortHead);
  if (checked > 0) shortParts.push(`${checked}/${total}`);
  if (photos > 0) shortParts.push(`📷${photos}`);
  if (complaint !== "none") {
    const day = note.complaintDate && /^\d{4}-\d{2}-\d{2}$/.test(note.complaintDate.trim()) ? shortDate(note.complaintDate.trim()) : "";
    shortParts.push(`민원 ${complaint === "completed" ? "완료" : "접수"}${day ? ` ${day}` : ""}`);
  }

  const summary = fieldNoteSummary(note, total);
  const savedAt = fieldNoteUpdatedText(note);
  const tone: VisitBadge["tone"] = visited ? "visited" : checked > 0 ? "checked" : "complaint";
  return {
    text: parts.join(" · "),
    short: shortParts.join(" · "),
    tone,
    title: ['현장 방문 기록 — ', summary, savedAt ? ' · 저장 '+savedAt : '', ' (이 브라우저에만 저장)'].join(''),
  };
}

/** 목록·리포트 진행 요약에 쓰는 집계 */
export interface FieldProgress {
  /** 지금 목록의 후보 수 */
  total: number;
  /** 체크든 방문 기록이든 남아 있는 후보 수 */
  recorded: number;
  /** 방문 흔적(방문일·주차·메모·사진)이 있는 후보 수 */
  visited: number;
  /** 사진 장수 합계 */
  photos: number;
  /** 체크된 체크리스트 항목 수 합계 */
  checkedItems: number;
  /** 체크 가능한 항목 수(후보 수 × 항목 수) */
  checkedSlots: number;
  /** 방문 기록 후보 비율(0~100, 반올림) */
  percent: number;
  /** 민원 접수(접수완료 + 처리완료) 기록이 있는 후보 수 */
  complaints: number;
  /** 그중 처리완료 후보 수 */
  complaintCompleted: number;
}

/**
 * 후보 목록과 브라우저 기록으로 진행률을 센다.
 * 목록에 없는 후보의 기록은 세지 않는다(화면에 보이는 목록 기준).
 */
export function fieldProgressOf(
  candidates: readonly { id: string }[],
  notes: FieldNotes,
  totalItems: number = FIELD_CHECK_ITEMS_COUNT,
): FieldProgress {
  const total = totalOf(totalItems);
  const list = Array.isArray(candidates) ? candidates : [];
  let recorded = 0;
  let visited = 0;
  let photos = 0;
  let checkedItems = 0;
  let complaints = 0;
  let complaintCompleted = 0;

  for (const candidate of list) {
    const note = candidate && typeof candidate.id === "string" ? notes[candidate.id] : undefined;
    if (!note) continue;
    const visit = hasVisitRecord(note);
    const complaint = complaintStatusOf(note);
    if (note.checkedKeys.length > 0 || visit || complaint !== "none") recorded += 1;
    if (visit) visited += 1;
    if (complaint !== "none") {
      complaints += 1;
      if (complaint === "completed") complaintCompleted += 1;
    }
    checkedItems += note.checkedKeys.length;
    photos += fieldPhotosOf(note).length;
  }

  const size = list.length;
  return {
    total: size,
    recorded,
    visited,
    photos,
    checkedItems,
    checkedSlots: size * total,
    percent: size > 0 ? Math.round((visited / size) * 100) : 0,
    complaints,
    complaintCompleted,
  };
}

/**
 * 진행 요약 한 줄 — `현장 확인 5/73건 (7%) · 기록 12건 · 사진 7장`.
 * 후보가 없으면 null(빈 목록에는 진행률을 그리지 않는다).
 */
export function fieldProgressText(progress: FieldProgress): string | null {
  if (!progress || progress.total <= 0) return null;
  const parts = [`현장 확인 ${progress.visited}/${progress.total}건 (${progress.percent}%)`];
  const complaintOnly = progress.recorded - progress.visited;
  if (complaintOnly > 0) {
    const checkedOnly = Math.max(0, complaintOnly - (progress.complaints ?? 0));
    if (checkedOnly > 0) parts.push(`체크만 ${checkedOnly}건`);
  }
  if (progress.recorded === 0) parts.push("기록 없음");
  if (progress.photos > 0) parts.push(`사진 ${progress.photos}장`);
  if ((progress.complaints ?? 0) > 0) {
    parts.push(`민원 접수 ${progress.complaints}건`);
    if ((progress.complaintCompleted ?? 0) > 0) parts.push(`처리완료 ${progress.complaintCompleted}건`);
  }
  return parts.join(" · ");
}

/** 진행 막대 보조 문구 — 화면 낭독기용 (`현장 확인 5/73건, 7퍼센트`) */
export function fieldProgressLabel(progress: FieldProgress): string {
  if (!progress || progress.total <= 0) return "현장 확인 기록 없음";
  return `현장 확인 ${progress.visited}/${progress.total}건, ${progress.percent}퍼센트`;
}
