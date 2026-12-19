/**
 * 현장 기록 → CSV·Markdown 내보내기에 담는 요약
 *
 * 현장 방문 기록(방문일·동시 주차·체크 수·사진 장수·메모)은 브라우저(`localStorage`)에만 있다.
 * 내보내기 파일은 서버가 만들므로, 화면이 **요약만** 서버로 보내고 서버가 검증해 CSV 칸·Markdown 블록으로 넣는다.
 * - 사진 본문(data URL)은 내보내지 않는다. 장수만 센다(파일을 수십 배로 키우지 않게).
 * - 서버는 저장하지 않는다: 받은 요약을 응답 본문에 넣어 바로 돌려준다.
 * - 형식이 맞지 않는 값은 지어내지 않고 버린다(`parseFieldRecords`).
 */

import { FIELD_CHECK_ITEMS_COUNT } from "./field-report";
import { formatDateTime } from "./format";
import { FIELD_PHOTO_MAX } from "./field-photos";
import {
  FIELD_COMPLAINT_STATUS_LABEL,
  complaintStatusOf,
  fieldPhotosOf,
  isDateString,
  sanitizeComplaintRegNo,
  type FieldNote,
  type FieldNotes,
} from "./field-notes";

/** 한 번에 내보낼 수 있는 기록 수 상한 (요청 본문 보호) */
export const FIELD_RECORD_EXPORT_MAX = 500;
/** 메모 최대 길이 (저장 규칙과 같다) */
export const FIELD_RECORD_MEMO_MAX = 2000;
/** 후보 ID 최대 길이 */
const FIELD_RECORD_ID_MAX = 120;
/** 동시 주차 표기 최대 길이 */
const FIELD_RECORD_PARKING_MAX = 20;
/** 체크 키 최대 개수 (저장 규칙과 같다) */
const FIELD_RECORD_CHECKED_MAX = 200;

/** 내보내기에 담는 현장 기록 한 건 (사진은 장수만) */
export interface FieldRecordExport {
  /** 방문일 `YYYY-MM-DD` (없으면 null) */
  visitDate: string | null;
  /** 현장에서 센 동시 주차 대수 */
  parkingCount: string | null;
  /** 체크한 체크리스트 항목 수 */
  checkedCount: number;
  /** 첨부한 현장 사진 장수 */
  photoCount: number;
  /** 현장 메모 (여러 줄 허용) */
  memo: string | null;
  /** 기록 저장 시각 ISO */
  updatedAt: string | null;
  /** 민원 접수 상태 — 민원 기록이 있을 때만 들어간다(없으면 키 자체가 없다) */
  complaintStatus?: "submitted" | "completed";
  /** 민원 접수번호 (예: `1AA-2612-0278776`, 없으면 null) */
  complaintRegNo?: string | null;
  /** 민원 접수일 `YYYY-MM-DD` (없으면 null) */
  complaintDate?: string | null;
}

/** 후보 ID → 내보내기용 현장 기록 */
export type FieldRecordMap = Record<string, FieldRecordExport>;

/** CSV에서 현장 기록이 있을 때만 덧붙이는 열 (기존 열 순서는 그대로 둔다) */
export const FIELD_RECORD_COLUMNS = ["현장방문일", "동시주차", "현장체크", "현장사진", "현장메모", "기록저장"] as const;

/** CSV에서 민원 기록이 있을 때만 현장 기록 열 뒤에 덧붙이는 3열 */
export const FIELD_COMPLAINT_COLUMNS = ["민원상태", "민원접수번호", "민원접수일"] as const;

function totalOf(totalItems: number | undefined): number {
  return typeof totalItems === "number" && Number.isFinite(totalItems) && totalItems > 0
    ? Math.round(totalItems)
    : FIELD_CHECK_ITEMS_COUNT;
}

/** 방문 흔적(방문일·주차·메모·사진)이 있는가 — 체크만 한 기록은 제외 */
export function hasFieldVisit(record: FieldRecordExport | null | undefined): boolean {
  if (!record) return false;
  return Boolean(record.visitDate || record.parkingCount || record.memo || record.photoCount > 0);
}

/** 민원 접수 기록이 있는가 */
export function hasFieldComplaint(record: FieldRecordExport | null | undefined): boolean {
  if (!record) return false;
  return record.complaintStatus === "submitted" || record.complaintStatus === "completed";
}

/**
 * 저장된 기록 한 건을 내보내기 요약으로 바꾼다.
 * 남길 것이 없는 기록(빈 기록)이면 null.
 */
export function fieldRecordOf(
  note:
    | (Pick<FieldNote, "checkedKeys" | "visitDate" | "parkingCount" | "memo" | "photos" | "updatedAt"> &
        Partial<Pick<FieldNote, "complaintStatus" | "complaintRegNo" | "complaintDate">>)
    | null
    | undefined,
  totalItems: number = FIELD_CHECK_ITEMS_COUNT,
): FieldRecordExport | null {
  if (!note) return null;
  const checkedCount = Array.isArray(note.checkedKeys)
    ? Math.min(note.checkedKeys.length, FIELD_RECORD_CHECKED_MAX)
    : 0;
  const photoCount = Math.min(fieldPhotosOf(note).length, FIELD_PHOTO_MAX);
  const visitDate = isDateString(note.visitDate) ? note.visitDate.trim() : null;
  const parkingCount = typeof note.parkingCount === "string" && note.parkingCount.trim()
    ? note.parkingCount.trim().slice(0, FIELD_RECORD_PARKING_MAX)
    : null;
  const memo = typeof note.memo === "string" && note.memo.trim() ? note.memo.trim().slice(0, FIELD_RECORD_MEMO_MAX) : null;
  const record: FieldRecordExport = {
    visitDate,
    parkingCount,
    checkedCount,
    photoCount,
    memo,
    updatedAt: typeof note.updatedAt === "string" && note.updatedAt.trim() ? note.updatedAt.trim() : null,
  };
  // 민원 기록은 있을 때만 키를 넣는다(기록 없는 예전 형식과 모양이 같게).
  const complaint = complaintStatusOf(note);
  if (complaint !== "none") {
    record.complaintStatus = complaint;
    record.complaintRegNo = sanitizeComplaintRegNo(note.complaintRegNo);
    record.complaintDate = isDateString(note.complaintDate) ? note.complaintDate.trim() : null;
  }
  return isEmptyFieldRecord(record) ? null : record;
}

function isEmptyFieldRecord(record: FieldRecordExport): boolean {
  return (
    !record.visitDate &&
    !record.parkingCount &&
    !record.memo &&
    record.checkedCount === 0 &&
    record.photoCount === 0 &&
    !hasFieldComplaint(record)
  );
}

function isCandidateId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= FIELD_RECORD_ID_MAX;
}

/**
 * 기록 묶음에서 내보낼 요약만 골라 낸다.
 * - `ids`를 주면 그 후보들의 기록만 담는다(지금 화면 목록과 같은 목록).
 * - 키는 정렬해 파일 diff를 안정시킨다.
 */
export function fieldRecordsFor(notes: FieldNotes, ids?: readonly string[] | null): FieldRecordMap {
  const out: FieldRecordMap = {};
  if (!notes || typeof notes !== "object") return out;
  const keys = Array.isArray(ids) ? [...new Set(ids)] : Object.keys(notes);
  const sorted = keys.filter(isCandidateId).sort();
  for (const id of sorted) {
    if (Object.keys(out).length >= FIELD_RECORD_EXPORT_MAX) break;
    const record = fieldRecordOf(notes[id]);
    if (record) out[id] = record;
  }
  return out;
}

function intInRange(value: unknown, min: number, max: number): number | null {
  const num =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value.trim())
        : Number.NaN;
  if (!Number.isFinite(num)) return null;
  const rounded = Math.round(num);
  if (rounded < min || rounded > max) return null;
  return rounded;
}

function textOf(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\r\n/g, "\n").trim();
  if (!text) return null;
  return text.length > maxLength ? text.slice(0, maxLength) : text;
}

/**
 * 서버가 요청 본문의 기록을 검증해 받아들인다(모르는 값·범위 밖 값은 버린다).
 * 브라우저가 보낸 요약을 그대로 믿지 않고 저장 규칙과 같은 한도로 다시 자른다.
 */
export function parseFieldRecords(input: unknown): FieldRecordMap {
  const out: FieldRecordMap = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;

  for (const [rawId, value] of Object.entries(input as Record<string, unknown>)) {
    if (Object.keys(out).length >= FIELD_RECORD_EXPORT_MAX) break;
    const id = rawId.trim();
    if (!isCandidateId(id)) continue;
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const raw = value as Partial<Record<keyof FieldRecordExport, unknown>>;

    const visitDateRaw = typeof raw.visitDate === "string" ? raw.visitDate.trim() : null;
    const record: FieldRecordExport = {
      visitDate: isDateString(visitDateRaw) ? visitDateRaw : null,
      parkingCount: textOf(raw.parkingCount, FIELD_RECORD_PARKING_MAX) ?? (typeof raw.parkingCount === "number" && Number.isFinite(raw.parkingCount) ? String(raw.parkingCount) : null),
      checkedCount: intInRange(raw.checkedCount, 0, FIELD_RECORD_CHECKED_MAX) ?? 0,
      photoCount: intInRange(raw.photoCount, 0, FIELD_PHOTO_MAX) ?? 0,
      memo: textOf(raw.memo, FIELD_RECORD_MEMO_MAX),
      updatedAt:
        typeof raw.updatedAt === "string" && raw.updatedAt.trim() && Number.isFinite(Date.parse(raw.updatedAt.trim()))
          ? raw.updatedAt.trim().slice(0, 40)
          : null,
    };
    // 민원 기록 — 상태가 없어도 접수번호·접수일이 있으면 접수완료로 본다. 없으면 키를 넣지 않는다.
    const complaintRegNo = sanitizeComplaintRegNo(raw.complaintRegNo);
    const complaintDateRaw = typeof raw.complaintDate === "string" ? raw.complaintDate.trim() : null;
    const complaintDate = isDateString(complaintDateRaw) ? complaintDateRaw : null;
    const complaintStatus =
      raw.complaintStatus === "submitted" || raw.complaintStatus === "completed"
        ? raw.complaintStatus
        : complaintRegNo || complaintDate
          ? "submitted"
          : null;
    if (complaintStatus) {
      record.complaintStatus = complaintStatus;
      record.complaintRegNo = complaintRegNo;
      record.complaintDate = complaintDate;
    }
    if (isEmptyFieldRecord(record)) continue;
    out[id] = record;
  }
  return out;
}

/** `2026-12-04` → `12-04` */
function shortDate(visitDate: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(visitDate.trim());
  return match ? `${match[1]}-${match[2]}` : visitDate.trim();
}

function parkingText(parkingCount: string): string {
  return `동시 주차 ${parkingCount}${/^\d+$/.test(parkingCount) ? "대" : ""}`;
}

/**
 * 민원 기록 문서용 문구 — `접수완료 · 접수일 2026-12-09 · 접수번호 1AA-2612-0278776`.
 * 민원 기록이 없으면 null.
 */
export function fieldRecordComplaintText(record: FieldRecordExport | null | undefined): string | null {
  if (!hasFieldComplaint(record) || !record) return null;
  const parts = [FIELD_COMPLAINT_STATUS_LABEL[record.complaintStatus!]];
  if (isDateString(record.complaintDate)) parts.push(`접수일 ${record.complaintDate!.trim()}`);
  if (record.complaintRegNo) parts.push(`접수번호 ${record.complaintRegNo}`);
  return parts.join(" · ");
}

/**
 * Markdown 상세에 쓰는 한 줄 — `방문 2026-12-04 · 동시 주차 6대 · 체크 5/17 · 사진 2장 · 저장 2026-12-10 11:14`.
 * 방문일 없이 주차·메모·사진만 있으면 날짜를 지어내지 않고 `방문 기록`으로 적는다.
 */
export function fieldRecordLine(
  record: FieldRecordExport,
  totalItems: number = FIELD_CHECK_ITEMS_COUNT,
): string {
  const total = totalOf(totalItems);
  const parts: string[] = [];
  if (record.visitDate) parts.push(`방문 ${record.visitDate}`);
  else if (hasFieldVisit(record)) parts.push("방문 기록");
  if (record.parkingCount) parts.push(parkingText(record.parkingCount));
  parts.push(`체크 ${record.checkedCount}/${total}`);
  if (record.photoCount > 0) parts.push(`사진 ${record.photoCount}장`);
  const complaint = fieldRecordComplaintText(record);
  if (complaint) parts.push(`민원 ${complaint}`);
  if (record.updatedAt) parts.push(`저장 ${formatDateTime(record.updatedAt)}`);
  return parts.join(" · ");
}

/**
 * 요약 표·CSV 보조용 짧은 표기 — `방문 12-04 · 주차 6대 · 체크 5/17 · 사진 2장`.
 * 현장 기록이 비어 있으면 `-`.
 */
export function fieldRecordShortText(
  record: FieldRecordExport | null | undefined,
  totalItems: number = FIELD_CHECK_ITEMS_COUNT,
): string {
  if (!record || isEmptyFieldRecord(record)) return "-";
  const total = totalOf(totalItems);
  const parts: string[] = [];
  if (record.visitDate) parts.push(`방문 ${shortDate(record.visitDate)}`);
  else if (hasFieldVisit(record)) parts.push("방문");
  if (record.parkingCount) parts.push(`주차 ${record.parkingCount}`);
  parts.push(`체크 ${record.checkedCount}/${total}`);
  if (record.photoCount > 0) parts.push(`사진 ${record.photoCount}장`);
  if (hasFieldComplaint(record)) {
    const day = isDateString(record.complaintDate) ? ` ${shortDate(record.complaintDate!.trim())}` : "";
    parts.push(`민원 ${record.complaintStatus === "completed" ? "완료" : "접수"}${day}`);
  }
  return parts.join(" · ");
}

/** 머리말 요약 — `현장 기록 3건 (방문 2건 · 사진 5장)`. 기록이 없으면 null */
export function fieldRecordSummaryText(records: readonly FieldRecordExport[] | null | undefined): string | null {
  if (!Array.isArray(records) || records.length === 0) return null;
  const visited = records.filter((record) => hasFieldVisit(record)).length;
  const photos = records.reduce((sum, record) => sum + (record.photoCount > 0 ? record.photoCount : 0), 0);
  const complaints = records.filter((record) => hasFieldComplaint(record)).length;
  const completed = records.filter((record) => record.complaintStatus === "completed").length;
  const parts = [`현장 기록 ${records.length}건`];
  if (visited > 0) parts.push(`방문 ${visited}건`);
  if (photos > 0) parts.push(`사진 ${photos}장`);
  if (complaints > 0) {
    parts.push(`민원 접수 ${complaints}건`);
    if (completed > 0) parts.push(`처리완료 ${completed}건`);
  }
  return parts.join(" · ");
}

/** CSV에 덧붙일 현장 기록 칸 6개 (기록이 없으면 빈 칸) */
export function fieldRecordCells(record: FieldRecordExport | null | undefined): string[] {
  if (!record) return FIELD_RECORD_COLUMNS.map(() => "");
  return [
    record.visitDate ?? "",
    record.parkingCount ?? "",
    record.checkedCount > 0 ? `${record.checkedCount}/${FIELD_CHECK_ITEMS_COUNT}` : "",
    record.photoCount > 0 ? String(record.photoCount) : "",
    record.memo ?? "",
    record.updatedAt ? formatDateTime(record.updatedAt) : "",
  ];
}

/** CSV에 덧붙일 민원 기록 칸 3개 — 민원 기록이 없으면 빈 칸 */
export function fieldRecordComplaintCells(record: FieldRecordExport | null | undefined): string[] {
  if (!hasFieldComplaint(record) || !record) return FIELD_COMPLAINT_COLUMNS.map(() => "");
  return [
    FIELD_COMPLAINT_STATUS_LABEL[record.complaintStatus!],
    record.complaintRegNo ?? "",
    record.complaintDate ?? "",
  ];
}
