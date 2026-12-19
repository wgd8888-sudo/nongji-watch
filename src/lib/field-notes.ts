/**
 * 현장 방문 기록 저장 (후보 ID별) — 순수 클라이언트 `localStorage` 영속화
 *
 * 후보 상세 드로어에서 체크한 체크리스트 상태와 현장 메모(방문일·동시 주차 대수·메모)를
 * 브라우저에 남겨, 창을 닫았다 다시 열어도 이어서 볼 수 있게 한다.
 * - 서버·DB·과금 없음: `localStorage`만 쓴다. 브라우저(기기)별로만 남는다.
 * - 저장 포맷은 버전이 있는 JSON 한 덩어리(`{ version, notes }`)이고, 깨진 값은 버리는 쪽으로 관대하게 읽는다.
 * - 화면과 테스트가 같은 규칙(직렬화·정규화·요약 문구)을 쓰도록 여기에 모은다.
 */

import { FIELD_CHECK_ITEMS_COUNT, markChecklistInMarkdown, type FieldCheckItem } from "./field-report";
import { formatDateTime } from "./format";
import {
  isQuotaExceededError,
  normalizeFieldPhotos,
  type FieldPhoto,
  type FieldPhotoStorageFailure,
} from "./field-photos";

/** localStorage 키 (포맷을 바꾸면 버전을 올린다) */
export const FIELD_NOTE_STORAGE_KEY = "nongji.field-notes.v1";
export const FIELD_NOTE_VERSION = 1;

/** 메모 최대 길이 (localStorage 용량·화면 길이 보호) */
export const FIELD_NOTE_MEMO_MAX = 2000;
/** 후보 ID 최대 길이 */
const CANDIDATE_ID_MAX = 120;
/** 한 후보에 저장하는 체크 키 최대 개수 */
const CHECKED_KEYS_MAX = 200;

/** 민원(국민신문고) 접수 상태 — 미접수 / 접수완료 / 처리완료 */
export type FieldComplaintStatus = "none" | "submitted" | "completed";

/** 화면 선택 순서 (미접수 → 접수완료 → 처리완료) */
export const FIELD_COMPLAINT_STATUSES: readonly FieldComplaintStatus[] = ["none", "submitted", "completed"];

/** 화면·문서 표기 */
export const FIELD_COMPLAINT_STATUS_LABEL: Record<FieldComplaintStatus, string> = {
  none: "미접수",
  submitted: "접수완료",
  completed: "처리완료",
};

/** 민원 접수번호 최대 길이 (예: `1AA-2612-0278776`) */
export const FIELD_COMPLAINT_REG_NO_MAX = 40;

export interface FieldNote {
  /** 체크한 체크리스트 항목 key */
  checkedKeys: string[];
  /** 방문일 `YYYY-MM-DD` (없으면 null) */
  visitDate: string | null;
  /** 현장에서 센 동시 주차 대수 (숫자 외 표기도 허용: "5", "5~6") */
  parkingCount: string | null;
  /** 현장 메모 (여러 줄 허용) */
  memo: string | null;
  /** 현장 사진 (최대 `FIELD_PHOTO_MAX`장, `data:image/...` 압축본) — 없으면 빈 배열 */
  photos?: FieldPhoto[];
  /** 민원(국민신문고) 접수 상태 — 없거나 잘못된 값이면 "none"(미접수) */
  complaintStatus?: FieldComplaintStatus;
  /** 민원 접수번호 (예: `1AA-2612-0278776`, 없으면 null) */
  complaintRegNo?: string | null;
  /** 민원 접수일 `YYYY-MM-DD` (없으면 null) */
  complaintDate?: string | null;
  /** 마지막 저장 시각 ISO (없으면 null) */
  updatedAt: string | null;
}

/** 후보 ID → 현장 방문 기록 */
export type FieldNotes = Record<string, FieldNote>;

/** `localStorage` 중 이 모듈이 쓰는 부분만 (테스트에서 가짜 저장소를 넣기 쉽게) */
export interface FieldNoteStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function emptyFieldNote(): FieldNote {
  return {
    checkedKeys: [],
    visitDate: null,
    parkingCount: null,
    memo: null,
    photos: [],
    complaintStatus: "none",
    complaintRegNo: null,
    complaintDate: null,
    updatedAt: null,
  };
}

/** 기록의 사진 목록 (없으면 빈 배열) */
export function fieldPhotosOf(note: Pick<FieldNote, "photos"> | null | undefined): FieldPhoto[] {
  if (!note || !Array.isArray(note.photos)) return [];
  return note.photos;
}

function textOrNull(value: unknown, maxLength: number, allowNumber = false): string | null {
  if (allowNumber && typeof value === "number" && Number.isFinite(value)) value = String(value);
  if (typeof value !== "string") return null;
  const text = value.replace(/\r\n/g, "\n").trim();
  if (!text) return null;
  return text.length > maxLength ? text.slice(0, maxLength) : text;
}

/** `YYYY-MM-DD` 형식이고 실제 달력 날짜인지 */
export function isDateString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** 민원 접수 상태 값 정리 — 아는 값이 아니면 "none" */
export function normalizeComplaintStatus(value: unknown): FieldComplaintStatus {
  return value === "submitted" || value === "completed" ? value : "none";
}

/**
 * 민원 접수번호 정리 — 앞뒤 공백 제거, 영문 대문자, 공백·허용 외 문자 제거, 40자 제한.
 * 허용 문자: 영문·숫자·하이픈. 남는 글자가 없으면 null.
 */
export function sanitizeComplaintRegNo(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[^0-9A-Z-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "");
  if (!cleaned) return null;
  const cut = cleaned.slice(0, FIELD_COMPLAINT_REG_NO_MAX).replace(/-+$/, "");
  return cut || null;
}

/**
 * 민원 접수 상태(저장값 기준). 상태가 "none"이어도 접수번호·접수일이 있으면 접수완료로 본다.
 * 정규화를 거친 기록은 이미 접수완료로 저장되지만, 손으로 만든 객체도 안전하게 다룬다.
 */
export function complaintStatusOf(
  note: Pick<FieldNote, "complaintStatus" | "complaintRegNo" | "complaintDate"> | null | undefined,
): FieldComplaintStatus {
  if (!note) return "none";
  const status = normalizeComplaintStatus(note.complaintStatus);
  if (status !== "none") return status;
  const hasRegNo = typeof note.complaintRegNo === "string" && sanitizeComplaintRegNo(note.complaintRegNo) !== null;
  const hasDate = isDateString(note.complaintDate);
  return hasRegNo || hasDate ? "submitted" : "none";
}

/** 민원 기록(접수·처리)이 하나라도 있는가 */
export function hasComplaintRecord(
  note: Pick<FieldNote, "complaintStatus" | "complaintRegNo" | "complaintDate"> | null | undefined,
): boolean {
  return complaintStatusOf(note) !== "none";
}

/** 민원 기록 한 줄 요약 — `민원 접수완료 (2026-12-09 · 1AA-2612-0278776)` (없으면 null) */
export function complaintSummaryText(
  note: Pick<FieldNote, "complaintStatus" | "complaintRegNo" | "complaintDate"> | null | undefined,
): string | null {
  const status = complaintStatusOf(note);
  if (status === "none" || !note) return null;
  const details: string[] = [];
  if (isDateString(note.complaintDate)) details.push(note.complaintDate.trim());
  const regNo = sanitizeComplaintRegNo(note.complaintRegNo);
  if (regNo) details.push(regNo);
  const label = `민원 ${FIELD_COMPLAINT_STATUS_LABEL[status]}`;
  return details.length > 0 ? `${label} (${details.join(" · ")})` : label;
}

/** 문서·인쇄용 민원 기록 문구 — `접수완료 · 접수일 2026-12-09 · 접수번호 1AA-2612-0278776` (없으면 null) */
export function complaintRecordText(
  note: Pick<FieldNote, "complaintStatus" | "complaintRegNo" | "complaintDate"> | null | undefined,
): string | null {
  const status = complaintStatusOf(note);
  if (status === "none" || !note) return null;
  const parts = [FIELD_COMPLAINT_STATUS_LABEL[status]];
  if (isDateString(note.complaintDate)) parts.push(`접수일 ${note.complaintDate.trim()}`);
  const regNo = sanitizeComplaintRegNo(note.complaintRegNo);
  if (regNo) parts.push(`접수번호 ${regNo}`);
  return parts.join(" · ");
}

/** 저장된(또는 화면에서 들어온) 값을 안전한 기록으로 정규화한다. 잘못된 값은 비운다. */
export function normalizeFieldNote(input: unknown): FieldNote {
  if (!input || typeof input !== "object") return emptyFieldNote();
  const raw = input as Partial<Record<keyof FieldNote, unknown>>;

  const checkedKeys: string[] = [];
  if (Array.isArray(raw.checkedKeys)) {
    for (const value of raw.checkedKeys) {
      if (typeof value !== "string") continue;
      const key = value.trim();
      if (!key || key.length > CANDIDATE_ID_MAX || checkedKeys.includes(key)) continue;
      checkedKeys.push(key);
      if (checkedKeys.length >= CHECKED_KEYS_MAX) break;
    }
  }

  const complaintRegNo = sanitizeComplaintRegNo(raw.complaintRegNo);
  const complaintDate = isDateString(raw.complaintDate) ? raw.complaintDate.trim() : null;
  let complaintStatus = normalizeComplaintStatus(raw.complaintStatus);
  // 접수번호·접수일만 들어오고 상태가 비어 있으면 접수완료로 본다(미접수+접수번호 모순 방지).
  if (complaintStatus === "none" && (complaintRegNo || complaintDate)) complaintStatus = "submitted";

  return {
    checkedKeys,
    visitDate: isDateString(raw.visitDate) ? raw.visitDate.trim() : null,
    parkingCount: textOrNull(raw.parkingCount, 20, true),
    memo: textOrNull(raw.memo, FIELD_NOTE_MEMO_MAX),
    photos: normalizeFieldPhotos(raw.photos),
    complaintStatus,
    complaintRegNo,
    complaintDate,
    updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt.trim() ? raw.updatedAt.trim() : null,
  };
}

/** 체크·방문일·주차·메모·사진·민원 기록이 모두 비었는지 (빈 기록은 저장하지 않는다) */
export function isFieldNoteEmpty(
  note: Pick<FieldNote, "checkedKeys" | "visitDate" | "parkingCount" | "memo" | "photos"> &
    Partial<Pick<FieldNote, "complaintStatus" | "complaintRegNo" | "complaintDate">>,
): boolean {
  return (
    note.checkedKeys.length === 0 &&
    !note.visitDate &&
    !note.parkingCount &&
    !note.memo &&
    fieldPhotosOf(note).length === 0 &&
    !hasComplaintRecord(note)
  );
}

function isCandidateId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= CANDIDATE_ID_MAX;
}

/**
 * 저장 문자열을 기록 묶음으로 읽는다.
 * - `null`/빈 문자열/깨진 JSON/모르는 버전 → `{}` (화면은 빈 체크리스트로 시작)
 * - `{ version: 1, notes: { id: note } }` 형식
 */
export function parseFieldNotes(raw: string | null | undefined): FieldNotes {
  if (!raw || !raw.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object") return {};
  const container = parsed as { version?: unknown; notes?: unknown };
  if (container.version !== undefined && container.version !== FIELD_NOTE_VERSION) return {};
  const entries = (container.notes ?? {}) as Record<string, unknown>;
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) return {};

  const notes: FieldNotes = {};
  for (const [id, value] of Object.entries(entries)) {
    if (!isCandidateId(id)) continue;
    const note = normalizeFieldNote(value);
    if (isFieldNoteEmpty(note)) continue;
    notes[id] = note;
  }
  return notes;
}

/** 기록 묶음을 저장 문자열로 만든다 (키 순서 고정 — 테스트·diff 안정) */
export function serializeFieldNotes(notes: FieldNotes): string {
  const ordered: FieldNotes = {};
  for (const id of Object.keys(notes).sort()) {
    if (!isCandidateId(id)) continue;
    const note = normalizeFieldNote(notes[id]);
    if (isFieldNoteEmpty(note)) continue;
    ordered[id] = note;
  }
  return JSON.stringify({ version: FIELD_NOTE_VERSION, notes: ordered });
}

/** 후보 1건의 기록 (없으면 빈 기록) */
export function getFieldNote(notes: FieldNotes, candidateId: string | null | undefined): FieldNote {
  if (!candidateId) return emptyFieldNote();
  return notes[candidateId] ?? emptyFieldNote();
}

/** 현장 방문 기록 필터 — 전체 / 방문 기록 있음만 */
export type VisitFilter = "all" | "recorded";

/**
 * 실제 방문의 흔적(방문일·동시 주차·메모·현장 사진)이 있는 기록인가.
 * 체크리스트만 체크한 기록은 “방문 기록”으로 보지 않는다(현장에 가지 않고도 누를 수 있으므로).
 * 사진은 브라우저에서 고른 현장 사진이라 방문의 흔적으로 인정한다.
 */
export function hasVisitRecord(note: FieldNote | null | undefined): boolean {
  if (!note) return false;
  return Boolean(note.visitDate || note.parkingCount || note.memo || fieldPhotosOf(note).length > 0);
}

/** 저장된 기록 중 방문 기록이 있는 후보 ID 목록 (정렬 고정) */
export function visitedCandidateIds(notes: FieldNotes): string[] {
  return Object.keys(notes)
    .filter((id) => hasVisitRecord(notes[id]))
    .sort();
}

/** 후보 1건이 방문 기록 필터를 통과하는가 */
export function matchesVisitFilter(
  notes: FieldNotes,
  candidateId: string | null | undefined,
  filter: VisitFilter,
): boolean {
  if (filter === "all") return true;
  return hasVisitRecord(getFieldNote(notes, candidateId));
}

/** 후보 1건의 기록을 바꾼 새 묶음을 돌려준다. 빈 기록이 되면 키를 지운다. */
export function setFieldNote(notes: FieldNotes, candidateId: string, note: FieldNote): FieldNotes {
  if (!isCandidateId(candidateId)) return notes;
  const next: FieldNotes = { ...notes };
  const normalized = normalizeFieldNote(note);
  if (isFieldNoteEmpty(normalized)) delete next[candidateId];
  else next[candidateId] = normalized;
  return next;
}

/** 체크 상태 토글 */
export function toggleFieldNoteCheck(note: FieldNote, key: string, now?: string): FieldNote {
  const trimmed = key.trim();
  if (!trimmed) return note;
  const has = note.checkedKeys.includes(trimmed);
  const checkedKeys = has
    ? note.checkedKeys.filter((value) => value !== trimmed)
    : [...note.checkedKeys, trimmed].slice(0, CHECKED_KEYS_MAX);
  return { ...note, checkedKeys, updatedAt: now ?? new Date().toISOString() };
}

/** 방문일·주차 대수·메모 부분 갱신 (넘긴 항목만 바꾼다) */
export function patchFieldNote(
  note: FieldNote,
  patch: Partial<
    Pick<
      FieldNote,
      "visitDate" | "parkingCount" | "memo" | "photos" | "complaintStatus" | "complaintRegNo" | "complaintDate"
    >
  >,
  now?: string,
): FieldNote {
  return normalizeFieldNote({
    ...note,
    ...patch,
    updatedAt: now ?? new Date().toISOString(),
  });
}

/** KST 기준 오늘 `YYYY-MM-DD` (방문일 기본값) */
export function kstDateString(date: Date = new Date()): string {
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** 화면·리포트에 쓰는 한 줄 요약 (`체크 7/17 · 방문 2026-12-04 · 동시 주차 5대`) */
export function fieldNoteSummary(
  note: Pick<FieldNote, "checkedKeys" | "visitDate" | "parkingCount" | "memo" | "photos"> &
    Partial<Pick<FieldNote, "complaintStatus" | "complaintRegNo" | "complaintDate">>,
  totalItems: number = FIELD_CHECK_ITEMS_COUNT,
): string {
  const total = Number.isFinite(totalItems) && totalItems > 0 ? totalItems : FIELD_CHECK_ITEMS_COUNT;
  const parts = [`체크 ${note.checkedKeys.length}/${total}`];
  if (note.visitDate) parts.push(`방문 ${note.visitDate}`);
  if (note.parkingCount) {
    parts.push(`동시 주차 ${note.parkingCount}${/^\d+$/.test(note.parkingCount) ? "대" : ""}`);
  }
  if (note.memo) parts.push("메모 있음");
  const photos = fieldPhotosOf(note);
  if (photos.length > 0) parts.push(`사진 ${photos.length}장`);
  const complaint = complaintSummaryText(note);
  if (complaint) parts.push(complaint);
  return parts.join(" · ");
}

/** 마지막 저장 시각 표시용 (없으면 null) */
export function fieldNoteUpdatedText(note: Pick<FieldNote, "updatedAt">): string | null {
  if (!note.updatedAt) return null;
  return formatDateTime(note.updatedAt);
}

/** 브라우저 저장소 (서버 렌더·프라이빗 모드·권한 차단이면 null) */
export function browserFieldNoteStorage(): FieldNoteStorage | null {
  try {
    if (typeof window === "undefined") return null;
    const storage = window.localStorage;
    if (!storage) return null;
    // 접근 자체가 막히는 브라우저도 있어 실제 읽기로 확인한다.
    const probe = "__nongji_probe__";
    storage.setItem(probe, "1");
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

/**
 * 현장 방문 기록을 Markdown 블록으로 만든다 (복사·`.md` 저장 파일에 반영).
 * 체크 상태만 바뀐 경우(`- [x]`)는 체크박스가 보여 주므로, 방문일·주차·메모가 있을 때만 블록을 넣는다.
 */
export function visitRecordMarkdown(
  note: Pick<FieldNote, "checkedKeys" | "visitDate" | "parkingCount" | "memo" | "photos" | "updatedAt"> &
    Partial<Pick<FieldNote, "complaintStatus" | "complaintRegNo" | "complaintDate">>,
  totalItems: number = FIELD_CHECK_ITEMS_COUNT,
): string {
  const photos = fieldPhotosOf(note);
  const complaint = complaintRecordText(note);
  if (!note.visitDate && !note.parkingCount && !note.memo && photos.length === 0 && !complaint) return "";
  const lines: string[] = [];
  lines.push("**현장 방문 기록**");
  lines.push("");
  if (note.visitDate) lines.push(`- 방문일: ${note.visitDate}`);
  if (note.parkingCount) {
    lines.push(`- 현장 확인 동시 주차: ${note.parkingCount}${/^\d+$/.test(note.parkingCount) ? "대" : ""}`);
  }
  lines.push(`- 체크 항목: ${note.checkedKeys.length}/${totalItems}`);
  if (note.memo) {
    lines.push("- 현장 메모:");
    for (const line of note.memo.split("\n")) {
      lines.push(`  - ${line.replace(/\|/g, "\\|").trim() || "(빈 줄)"}`);
    }
  }
  if (photos.length > 0) {
    // 이미지 본문(data URL)은 파일을 수십 배로 키우므로 목록에는 이름·촬영 시각만 적는다.
    lines.push("- 현장 사진:");
    photos.forEach((photo, index) => {
      const taken = photo.takenAt ? ` · ${formatDateTime(photo.takenAt)}` : "";
      lines.push(`  - 사진 ${index + 1}: ${photo.name.replace(/\|/g, "\\|")}${taken}`);
    });
    lines.push("  - 사진 원본은 농지워치 화면의 현장 방문 기록과 인쇄/PDF에 첨부됩니다.");
  }
  if (complaint) lines.push(`- 민원 접수: ${complaint}`);
  if (note.updatedAt) lines.push(`- 기록 저장: ${formatDateTime(note.updatedAt)} (KST)`);
  return lines.join("\n");
}

/** 체크리스트 섹션 제목 — 방문 기록을 이 아래에 끼워 넣는다 */
const CHECKLIST_ANCHOR = "## 2. 현장 확인 체크리스트";

/**
 * 현장 확인 리포트 Markdown에 저장된 기록(체크·방문일·주차·메모)을 반영한다.
 * 화면에서 체크만 하고 저장하지 않은 상태도 그대로 넘길 수 있도록 순수 함수로 둔다.
 */
export function applyFieldNoteToMarkdown(
  markdown: string,
  items: FieldCheckItem[],
  note: Pick<FieldNote, "checkedKeys" | "visitDate" | "parkingCount" | "memo" | "photos" | "updatedAt"> &
    Partial<Pick<FieldNote, "complaintStatus" | "complaintRegNo" | "complaintDate">>,
): string {
  let output = markChecklistInMarkdown(markdown, items, note.checkedKeys);
  const block = visitRecordMarkdown(note, items.length);
  if (!block) return output;
  const index = output.indexOf(CHECKLIST_ANCHOR);
  if (index < 0) return `${output}\n\n${block}\n`;
  const insertAt = index + CHECKLIST_ANCHOR.length;
  output = `${output.slice(0, insertAt)}\n\n${block}${output.slice(insertAt)}`;
  return output;
}

/** 백업 파일 식별자 (다른 JSON과 구분) */
export const FIELD_NOTE_BACKUP_APP = "nongji-watch";
export const FIELD_NOTE_BACKUP_KIND = "field-notes-backup";

/** 기록이 바뀌었을 때 화면끼리 알리는 브라우저 이벤트 (가져오기 → 드로어 새로고침) */
export const FIELD_NOTES_EVENT = "nongji:field-notes-changed";

/** 저장된 기록이 몇 건인지 (화면 배지·백업 안내) */
export function countFieldNotes(notes: FieldNotes): number {
  return Object.keys(notes).length;
}

/** 백업 파일명: 농지워치_현장기록_백업_YYYYMMDD.json */
export function fieldNotesBackupFileName(exportedAt: string = new Date().toISOString()): string {
  const date = kstDateString(new Date(exportedAt)) || exportedAt.slice(0, 10);
  return `농지워치_현장기록_백업_${date.replace(/-/g, "")}.json`;
}

/**
 * 현장 기록 전체를 백업 JSON 문자열로 만든다 (브라우저 초기화·기기 이전 대비).
 * 저장 포맷(`{version, notes}`)을 그대로 품고, 사람이 열어 봐도 알아볼 수 있게 머리말을 붙인다.
 */
export function buildFieldNotesBackup(
  notes: FieldNotes,
  exportedAt: string = new Date().toISOString(),
): string {
  const ordered: FieldNotes = {};
  for (const id of Object.keys(notes).sort()) {
    if (!isCandidateId(id)) continue;
    const note = normalizeFieldNote(notes[id]);
    if (isFieldNoteEmpty(note)) continue;
    ordered[id] = note;
  }
  return JSON.stringify(
    {
      app: FIELD_NOTE_BACKUP_APP,
      kind: FIELD_NOTE_BACKUP_KIND,
      version: FIELD_NOTE_VERSION,
      exportedAt,
      noteCount: Object.keys(ordered).length,
      notes: ordered,
    },
    null,
    2,
  );
}

export interface FieldNotesImportResult {
  notes: FieldNotes;
  /** 파일에서 읽어 들인(정상) 기록 수 */
  parsed: number;
  /** 형식이 맞지 않아 건너뛴 항목 수 */
  skipped: number;
  /** 파일 전체를 읽지 못했을 때의 안내 (성공이면 null) */
  error: string | null;
}

/**
 * 백업 JSON을 읽는다. 두 형식을 모두 받는다.
 * - 백업 파일: `{ app, kind, version, exportedAt, notes: { id: note } }`
 * - 저장소 원본: `{ version, notes: { id: note } }`
 * 깨진 항목은 버리고 몇 건을 건너뛰었는지 함께 돌려준다(기존 기록은 건드리지 않는다).
 */
export function parseFieldNotesBackup(raw: string | null | undefined): FieldNotesImportResult {
  const empty: FieldNotesImportResult = { notes: {}, parsed: 0, skipped: 0, error: null };
  if (!raw || !raw.trim()) return { ...empty, error: "파일이 비어 있습니다." };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...empty, error: "JSON을 읽지 못했습니다. 백업 파일(.json)인지 확인해 주세요." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ...empty, error: "백업 파일 형식이 아닙니다." };
  }

  const container = parsed as { version?: unknown; notes?: unknown; kind?: unknown; app?: unknown };
  if (container.kind !== undefined && container.kind !== FIELD_NOTE_BACKUP_KIND) {
    return { ...empty, error: "농지워치 현장 기록 백업 파일이 아닙니다." };
  }
  if (container.version !== undefined && container.version !== FIELD_NOTE_VERSION) {
    return { ...empty, error: `지원하지 않는 백업 버전입니다(${String(container.version)}).` };
  }
  const entries = container.notes;
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
    return { ...empty, error: "백업 파일에 기록(notes)이 없습니다." };
  }

  const notes: FieldNotes = {};
  let skipped = 0;
  for (const [id, value] of Object.entries(entries as Record<string, unknown>)) {
    if (!isCandidateId(id)) {
      skipped += 1;
      continue;
    }
    const note = normalizeFieldNote(value);
    if (isFieldNoteEmpty(note)) {
      skipped += 1;
      continue;
    }
    notes[id] = note;
  }

  return { notes, parsed: Object.keys(notes).length, skipped, error: null };
}

export interface FieldNotesMergeStats {
  /** 새로 추가된 후보 기록 */
  added: number;
  /** 가져온 파일이 더 최신이라 교체된 기록 */
  updated: number;
  /** 브라우저에 있던 기록이 더 최신이라 그대로 둔 기록 */
  kept: number;
  /** 저장 시각이 같거나 없어 항목을 합친 기록 */
  merged: number;
}

function updatedTimeOf(note: FieldNote): number {
  if (!note.updatedAt) return 0;
  const time = Date.parse(note.updatedAt);
  return Number.isFinite(time) ? time : 0;
}

/** 같은 시각(또는 시각 없음)일 때 필드 단위로 안전하게 합친다 — 기존 값을 우선하고 빈 칸만 채운다. */
function mergeNoteFields(base: FieldNote, incoming: FieldNote, now?: string): FieldNote {
  const checkedKeys = [...base.checkedKeys];
  for (const key of incoming.checkedKeys) {
    if (!checkedKeys.includes(key)) checkedKeys.push(key);
  }
  // 민원 기록은 기존 값이 있으면 유지하고, 빈 칸만 들어온 값으로 채운다.
  const baseComplaint = complaintStatusOf(base);
  const incomingComplaint = complaintStatusOf(incoming);
  const complaintStatus = baseComplaint !== "none" ? baseComplaint : incomingComplaint;
  return normalizeFieldNote({
    checkedKeys,
    visitDate: base.visitDate ?? incoming.visitDate,
    parkingCount: base.parkingCount ?? incoming.parkingCount,
    memo: base.memo ?? incoming.memo,
    // 사진은 id 기준으로 합친다(같은 사진 중복 제거, 최대 장수 제한은 normalize 가 한다).
    photos: [...fieldPhotosOf(base), ...fieldPhotosOf(incoming)],
    complaintStatus,
    complaintRegNo: base.complaintRegNo ?? incoming.complaintRegNo ?? null,
    complaintDate: base.complaintDate ?? incoming.complaintDate ?? null,
    updatedAt: now ?? base.updatedAt ?? incoming.updatedAt ?? null,
  });
}

/**
 * 백업 기록을 브라우저의 기존 기록과 병합한다.
 * - 후보별로 `updatedAt`이 더 최신인 쪽을 남긴다(오래된 백업으로 덮어쓰지 않는다).
 * - 시각이 같거나 양쪽 다 없으면 체크는 합집합, 방문일·주차·메모는 기존 값이 빈 칸만 채운다.
 */
export function mergeFieldNotes(
  base: FieldNotes,
  incoming: FieldNotes,
  now?: string,
): { notes: FieldNotes; stats: FieldNotesMergeStats } {
  const notes: FieldNotes = { ...base };
  const stats: FieldNotesMergeStats = { added: 0, updated: 0, kept: 0, merged: 0 };

  for (const [id, rawIncoming] of Object.entries(incoming)) {
    if (!isCandidateId(id)) continue;
    const incomingNote = normalizeFieldNote(rawIncoming);
    if (isFieldNoteEmpty(incomingNote)) continue;
    const current = notes[id];
    if (!current) {
      notes[id] = incomingNote;
      stats.added += 1;
      continue;
    }
    const baseTime = updatedTimeOf(current);
    const incomingTime = updatedTimeOf(incomingNote);
    if (incomingTime > baseTime) {
      notes[id] = incomingNote;
      stats.updated += 1;
    } else if (baseTime > incomingTime) {
      stats.kept += 1;
    } else {
      notes[id] = mergeNoteFields(current, incomingNote, now);
      stats.merged += 1;
    }
  }

  return { notes, stats };
}

/** 저장된 기록 읽기 (실패하면 빈 묶음) */
export function readFieldNotes(storage: FieldNoteStorage | null = browserFieldNoteStorage()): FieldNotes {
  if (!storage) return {};
  try {
    return parseFieldNotes(storage.getItem(FIELD_NOTE_STORAGE_KEY));
  } catch {
    return {};
  }
}

/** 저장 결과 — 화면이 용량 초과와 저장 차단을 구분해 안내한다. */
export interface FieldNotesWriteResult {
  ok: boolean;
  /** 실패 이유 (성공이면 null) */
  reason: FieldPhotoStorageFailure | null;
}

/**
 * 기록 저장 (실패해도 화면은 계속 동작).
 * `QuotaExceededError` 여도 `setItem` 은 기존 값을 그대로 두므로 저장된 기록을 잃지 않는다.
 * 호출한 쪽이 사진 첨부를 되돌릴 수 있도록 실패 이유를 함께 돌려준다.
 */
export function writeFieldNotesDetailed(
  notes: FieldNotes,
  storage: FieldNoteStorage | null = browserFieldNoteStorage(),
): FieldNotesWriteResult {
  if (!storage) return { ok: false, reason: "unavailable" };
  try {
    storage.setItem(FIELD_NOTE_STORAGE_KEY, serializeFieldNotes(notes));
    return { ok: true, reason: null };
  } catch (error) {
    return { ok: false, reason: isQuotaExceededError(error) ? "quota" : "unknown" };
  }
}

/** 기록 저장 (성공 여부만) */
export function writeFieldNotes(
  notes: FieldNotes,
  storage: FieldNoteStorage | null = browserFieldNoteStorage(),
): boolean {
  return writeFieldNotesDetailed(notes, storage).ok;
}

/**
 * 같은 화면 안의 다른 컴포넌트(드로어)에 기록이 바뀌었음을 알린다.
 * 가져오기처럼 저장소를 직접 바꾼 뒤 호출한다. 브라우저가 없으면 조용히 넘어간다.
 */
export function notifyFieldNotesChanged(): void {
  try {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new Event(FIELD_NOTES_EVENT));
  } catch {
    // 이벤트를 막는 브라우저에서도 화면은 계속 동작한다.
  }
}
