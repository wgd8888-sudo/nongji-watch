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

/** localStorage 키 (포맷을 바꾸면 버전을 올린다) */
export const FIELD_NOTE_STORAGE_KEY = "nongji.field-notes.v1";
export const FIELD_NOTE_VERSION = 1;

/** 메모 최대 길이 (localStorage 용량·화면 길이 보호) */
export const FIELD_NOTE_MEMO_MAX = 2000;
/** 후보 ID 최대 길이 */
const CANDIDATE_ID_MAX = 120;
/** 한 후보에 저장하는 체크 키 최대 개수 */
const CHECKED_KEYS_MAX = 200;

export interface FieldNote {
  /** 체크한 체크리스트 항목 key */
  checkedKeys: string[];
  /** 방문일 `YYYY-MM-DD` (없으면 null) */
  visitDate: string | null;
  /** 현장에서 센 동시 주차 대수 (숫자 외 표기도 허용: "5", "5~6") */
  parkingCount: string | null;
  /** 현장 메모 (여러 줄 허용) */
  memo: string | null;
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
  return { checkedKeys: [], visitDate: null, parkingCount: null, memo: null, updatedAt: null };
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

  return {
    checkedKeys,
    visitDate: isDateString(raw.visitDate) ? raw.visitDate.trim() : null,
    parkingCount: textOrNull(raw.parkingCount, 20, true),
    memo: textOrNull(raw.memo, FIELD_NOTE_MEMO_MAX),
    updatedAt: typeof raw.updatedAt === "string" && raw.updatedAt.trim() ? raw.updatedAt.trim() : null,
  };
}

/** 체크·방문일·주차·메모가 모두 비었는지 (빈 기록은 저장하지 않는다) */
export function isFieldNoteEmpty(note: Pick<FieldNote, "checkedKeys" | "visitDate" | "parkingCount" | "memo">): boolean {
  return (
    note.checkedKeys.length === 0 &&
    !note.visitDate &&
    !note.parkingCount &&
    !note.memo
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
  patch: Partial<Pick<FieldNote, "visitDate" | "parkingCount" | "memo">>,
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
  note: Pick<FieldNote, "checkedKeys" | "visitDate" | "parkingCount" | "memo">,
  totalItems: number = FIELD_CHECK_ITEMS_COUNT,
): string {
  const total = Number.isFinite(totalItems) && totalItems > 0 ? totalItems : FIELD_CHECK_ITEMS_COUNT;
  const parts = [`체크 ${note.checkedKeys.length}/${total}`];
  if (note.visitDate) parts.push(`방문 ${note.visitDate}`);
  if (note.parkingCount) {
    parts.push(`동시 주차 ${note.parkingCount}${/^\d+$/.test(note.parkingCount) ? "대" : ""}`);
  }
  if (note.memo) parts.push("메모 있음");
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
  note: Pick<FieldNote, "checkedKeys" | "visitDate" | "parkingCount" | "memo" | "updatedAt">,
  totalItems: number = FIELD_CHECK_ITEMS_COUNT,
): string {
  if (!note.visitDate && !note.parkingCount && !note.memo) return "";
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
  note: Pick<FieldNote, "checkedKeys" | "visitDate" | "parkingCount" | "memo" | "updatedAt">,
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

/** 저장된 기록 읽기 (실패하면 빈 묶음) */
export function readFieldNotes(storage: FieldNoteStorage | null = browserFieldNoteStorage()): FieldNotes {
  if (!storage) return {};
  try {
    return parseFieldNotes(storage.getItem(FIELD_NOTE_STORAGE_KEY));
  } catch {
    return {};
  }
}

/** 기록 저장 (실패해도 화면은 계속 동작) */
export function writeFieldNotes(
  notes: FieldNotes,
  storage: FieldNoteStorage | null = browserFieldNoteStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(FIELD_NOTE_STORAGE_KEY, serializeFieldNotes(notes));
    return true;
  } catch {
    return false;
  }
}
