import type { Candidate } from "./types";
import { GRADE_LABEL } from "./constants";
import { resolveDisplayName } from "./display-name";
import { candidateCoordinate, coordSourceText } from "./coords";
import { adjacentProfileOf, adjacentProfileText, adjacentRiskText } from "./adjacent-risk";
import { adjacentEmphasisKeys, FIELD_CHECK_ITEMS_COUNT } from "./field-report";
import { fieldPhotosOf, hasVisitRecord, type FieldNote, type FieldNotes } from "./field-notes";
import { townOf } from "./field-plan";
import { VEHICLE_TIER_TEXT, vehicleProfileOf, type VehicleTier } from "./priority";

/**
 * 방문 동선 점검표 — 지금 화면의 필터·동선·정렬 그대로 후보를 A4 여러 장에 깔아
 * 현장에서 손으로 체크할 수 있게 만든 “목록 점검표”의 데이터.
 *
 * 후보 1건 드로어의 인쇄물(`FieldPrintSheet`)은 한 건을 자세히 보는 문서라, 73건을
 * 훑을 때는 한 장에 여러 건이 필요했다. 여기서는 후보별 핵심 정보(상호·지번·점수·
 * 차량유입·인접 정황·좌표·방문 기록)와 간략 체크 칸만 남겨 A4 한 장에 여러 건을 담는다.
 *
 * - 화면(ReportsView)과 테스트가 같은 문구를 쓰도록 순수 함수만 둔다(브라우저 저장소·인쇄 API 없음).
 * - 현장 기록은 브라우저에만 있으므로 넘겨받은 `FieldNotes`를 읽기만 한다.
 * - 좌표·인접 정황이 없는 후보는 값을 지어내지 않고 `-`로 둔다.
 * - 여러 읍면이 섞인 목록은 읍면별로 묶어 머리글을 넣는다(`fieldSheetTownGroupsOf`). 종이를 들고
 *   움직일 때 “여기서부터 덕산읍”이 보이지 않으면 같은 동네 후보를 페이지마다 다시 찾아야 했다.
 */

/** A4 한 장에 담는 후보 수 (간략 체크 칸에 손으로 표시할 여유를 남긴 값) */
export const FIELD_SHEET_ROWS_PER_PAGE = 14;
/** 페이지당 후보 수 상한 — 넘기면 표가 인쇄에서 잘린다 */
export const FIELD_SHEET_MAX_ROWS_PER_PAGE = 30;

/** 목록 점검표의 간략 체크 칸 — 체크리스트 17항목 중 현장에서 먼저 보는 6개만 짧게 */
export interface FieldSheetCheckBox {
  /** `field-report.ts` 체크리스트 항목 key */
  key: string;
  label: string;
}

export const FIELD_SHEET_CHECK_BOXES: readonly FieldSheetCheckBox[] = [
  { key: "fill-traces", label: "성토" },
  { key: "paving", label: "포장" },
  { key: "parking", label: "주차" },
  { key: "access-road", label: "출입로" },
  { key: "stockpile", label: "야적" },
  { key: "photo-parcel", label: "사진" },
];

/** 점검표 한 줄 (후보 1건) */
export interface FieldSheetRow {
  /** 목록 순서(1부터) — 화면·CSV의 번호와 같다 */
  no: number;
  id: string;
  /** 대표 상호 (없으면 `(상호 없음)`) */
  name: string;
  hasName: boolean;
  /** 상호 출처 — permit(인허가) / poi(지도) / none */
  nameSource: "permit" | "poi" | "none";
  sigunguName: string;
  legalDongName: string;
  jibun: string;
  /** 읍면 묶음 키 (`시군구코드:읍면`) — 점검표에서 같은 동네를 묶는 기준 */
  townKey: string;
  /** 읍면 이름 (`덕산읍`, 도시 지역은 동 이름, 못 찾으면 `기타`) */
  townLabel: string;
  /** `진천군 덕산읍 용몽리 379` — 지번 칸 한 줄 */
  placeText: string;
  address: string;
  score: number;
  grade: "high" | "medium" | "low";
  gradeLabel: string;
  /** `높음 · 카페·베이커리` / `미판정` */
  vehicleText: string;
  vehicleTier: VehicleTier;
  /** 인접 위험 정황 — 없으면 null */
  adjacentText: string | null;
  /** `필지 7곳 · 전 4곳 · 경계 맞닿음 · 최대 5,195㎡` — 없으면 null */
  adjacentDetail: string | null;
  /** `36.910435, 127.516799 (카카오 주소 검색)` — 좌표가 없으면 null */
  coordText: string | null;
  /** `미방문` / `방문 12-04 · 체크 5/17 · 사진 2장` / `체크 3/17` */
  visitText: string;
  /** 현장 방문 기록이 있는가(체크만 한 기록은 false) */
  visited: boolean;
  /** 체크만 한 기록이 있는가 */
  checkedOnly: boolean;
  memo: string | null;
  /** 이 후보의 중점 확인 항목 key (체크 칸에 ⚠ 표시) */
  emphasisKeys: string[];
}

/** `YYYY-MM-DD` → `MM-DD` (그 밖의 표기는 그대로) */
function shortDate(day: string | null | undefined): string {
  const text = (day ?? "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  return match ? `${match[2]}-${match[3]}` : text;
}

/** 지번 칸 — `진천군 덕산읍 용몽리 379` (법정동 이름에 읍면이 없으면 주소에서 찾아 넣는다) */
export function sheetPlaceTextOf(
  candidate: Pick<
    Candidate,
    "sigunguName" | "sigunguCode" | "legalDongName" | "legalDongCode" | "jibun" | "address"
  >,
): string {
  const sigungu = (candidate.sigunguName ?? "").trim();
  const legalDong = (candidate.legalDongName ?? "").trim();
  const town = townOf(candidate).label;
  // 읍면 이름이 법정동 이름 안에 이미 있으면(`덕산읍`) 두 번 적지 않는다.
  const townPart =
    town && town !== "기타" && (sigungu || legalDong) && !legalDong.includes(town) ? town : "";
  const parts = [sigungu, townPart, legalDong, (candidate.jibun ?? "").trim()].filter(Boolean);
  if (parts.length > 0) return parts.join(" ");
  return (candidate.address ?? "").trim();
}

/** 방문 기록 한 줄 — 방문일이 없으면 날짜를 지어내지 않는다 */
export function sheetVisitTextOf(
  note: FieldNote | null | undefined,
  totalItems: number = FIELD_CHECK_ITEMS_COUNT,
): string {
  if (!note) return "미방문";
  const total = Number.isFinite(totalItems) && totalItems > 0 ? Math.round(totalItems) : FIELD_CHECK_ITEMS_COUNT;
  const checked = Array.isArray(note.checkedKeys) ? note.checkedKeys.length : 0;
  const photos = fieldPhotosOf(note).length;
  const parts: string[] = [];
  if (hasVisitRecord(note)) {
    const day = shortDate(note.visitDate);
    parts.push(day ? `방문 ${day}` : "방문 기록");
  } else if (checked === 0) {
    return "미방문";
  }
  if (checked > 0) parts.push(`체크 ${checked}/${total}`);
  if (photos > 0) parts.push(`사진 ${photos}장`);
  return parts.join(" · ");
}

/** 위도·경도 5자리(약 1m) 표기 — 인쇄 점검표 좌표 칸을 짧게 유지한다 */
function coordTextOf(lat: number, lng: number): string {
  const round = (value: number) => String(Math.round(value * 1e5) / 1e5);
  return `${round(lat)}, ${round(lng)}`;
}

/** 후보 1건을 점검표 한 줄로 만든다 */
export function fieldSheetRowOf(
  candidate: Candidate,
  note: FieldNote | null | undefined,
  no: number,
): FieldSheetRow {
  const display = resolveDisplayName(candidate);
  const vehicle = vehicleProfileOf(candidate);
  const profile = adjacentProfileOf(candidate);
  const town = townOf(candidate);
  const coord = candidateCoordinate(candidate);
  const point = coord ? coordTextOf(coord.lat, coord.lng) : null;
  const visitText = sheetVisitTextOf(note);
  const visited = hasVisitRecord(note);
  const checked = Array.isArray(note?.checkedKeys) ? note!.checkedKeys.length : 0;

  return {
    no,
    id: candidate.id,
    name: display.name,
    hasName: display.hasName,
    nameSource: display.source,
    sigunguName: candidate.sigunguName,
    legalDongName: candidate.legalDongName,
    jibun: candidate.jibun,
    townKey: town.key,
    townLabel: town.label,
    placeText: sheetPlaceTextOf(candidate),
    address: candidate.address ?? "",
    score: candidate.score?.score ?? 0,
    grade: candidate.score?.grade ?? "low",
    gradeLabel: GRADE_LABEL[candidate.score?.grade ?? "low"],
    vehicleText: `${VEHICLE_TIER_TEXT[vehicle.tier]}${vehicle.sector ? ` · ${vehicle.sector}` : ""}`,
    vehicleTier: vehicle.tier,
    adjacentText: adjacentRiskText(profile),
    adjacentDetail: profile.total > 0 ? adjacentProfileText(profile) : null,
    coordText: point ? `${point} (${coordSourceText(coord?.coordSource, coord?.coordPrecision)})` : null,
    visitText,
    visited,
    checkedOnly: !visited && checked > 0,
    memo: (note?.memo ?? "").trim() || null,
    emphasisKeys: adjacentEmphasisKeys(profile),
  };
}

/** 지금 목록(필터·동선·정렬이 적용된 순서)을 점검표 줄로 바꾼다 */
export function fieldSheetRowsOf(
  candidates: readonly Candidate[],
  notes: FieldNotes = {},
): FieldSheetRow[] {
  const list = Array.isArray(candidates) ? candidates : [];
  return list.map((candidate, index) => fieldSheetRowOf(candidate, notes[candidate.id], index + 1));
}

/** 점검표 머리말 요약 — `후보 73건 · 미방문 72건 · 방문 1건 · 인접 정황 50건` */
export function fieldSheetSummaryText(rows: readonly FieldSheetRow[]): string {
  const list = Array.isArray(rows) ? rows : [];
  const visited = list.filter((row) => row.visited).length;
  const checkedOnly = list.filter((row) => row.checkedOnly).length;
  const risk = list.filter((row) => Boolean(row.adjacentText)).length;
  const parts = [`후보 ${list.length}건`, `미방문 ${list.length - visited}건`];
  if (visited > 0) parts.push(`방문 ${visited}건`);
  if (checkedOnly > 0) parts.push(`체크만 ${checkedOnly}건`);
  parts.push(`인접 정황 ${risk}건`);
  return parts.join(" · ");
}

/** 한 페이지 분량의 점검표 */
export interface FieldSheetPage {
  /** 1부터 */
  page: number;
  total: number;
  rows: FieldSheetRow[];
}

/** 페이지당 후보 수를 안전한 범위로 정리한다(잘못된 값은 기본값) */
export function normalizeRowsPerPage(rowsPerPage: unknown = FIELD_SHEET_ROWS_PER_PAGE): number {
  const value = Number(rowsPerPage);
  if (!Number.isFinite(value) || value < 1) return FIELD_SHEET_ROWS_PER_PAGE;
  return Math.min(Math.floor(value), FIELD_SHEET_MAX_ROWS_PER_PAGE);
}

/**
 * 점검표를 A4 페이지 단위로 나눈다.
 * 순서는 넘겨받은 순서 그대로이고, 후보를 빠뜨리거나 겹쳐 넣지 않는다.
 * 후보가 없으면 빈 배열(인쇄할 페이지가 없다).
 *
 * 페이지 용량은 **줄(line) 기준**이다 — 읍면 묶음 머리글도 한 줄을 쓰므로, 머리글이 많이 붙는 날에도
 * 한 장을 넘치지 않고 다음 장으로 넘어간다(머리글을 세지 않으면 14건 + 머리글로 한 장이 넘쳐
 * 빈 페이지가 생겼다).
 */
export function fieldSheetPagesOf(
  rows: readonly FieldSheetRow[],
  rowsPerPage: number = FIELD_SHEET_ROWS_PER_PAGE,
): FieldSheetPage[] {
  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) return [];
  const perPage = normalizeRowsPerPage(rowsPerPage);
  const runSizes = fieldSheetTownRunSizesOf(list);
  const isRunStart = (index: number) => index === 0 || list[index].townKey !== list[index - 1].townKey;
  const headLines = (index: number) =>
    isRunStart(index) && runSizes[index] >= FIELD_SHEET_TOWN_GROUP_MIN_ROWS ? 1 : 0;
  const continuedLines = (index: number) =>
    index > 0 && !isRunStart(index) && runSizes[index] >= FIELD_SHEET_TOWN_GROUP_MIN_ROWS ? 1 : 0;
  const chunks: FieldSheetRow[][] = [];
  let current: FieldSheetRow[] = [];
  let lines = 0;
  list.forEach((row, index) => {
    let cost = 1 + headLines(index);
    if (current.length > 0 && lines + cost > perPage) {
      chunks.push(current);
      current = [];
      lines = 0;
      // 새 장 첫 줄 앞에는 이어짐 머리글이 붙으므로 그 줄도 센다
      cost = 1 + continuedLines(index);
    }
    current.push(row);
    lines += cost;
  });
  if (current.length > 0) chunks.push(current);
  const total = chunks.length;
  return chunks.map((chunk, index) => ({ page: index + 1, total, rows: chunk }));
}

/** 인쇄물 페이지 표기 — `1 / 6쪽` */
export function fieldSheetPageLabelOf(page: FieldSheetPage): string {
  return `${page.page} / ${page.total}쪽`;
}

/** 점검표의 읍면 묶음 하나 (요약용) */
export interface FieldSheetTownCount {
  key: string;
  /** 표시 이름 — 같은 이름의 읍면이 두 시군구에 있으면 `진천군 덕산읍` */
  label: string;
  count: number;
}

/**
 * 지금 목록의 읍면별 후보 수 — 목록에 처음 나온 순서를 지킨다(화면·필터 순서와 같게).
 * 같은 이름의 읍면이 두 시군구에 있으면(`신사동`) 시군구를 붙여 구분한다.
 */
export function fieldSheetTownCountsOf(rows: readonly FieldSheetRow[]): FieldSheetTownCount[] {
  const list = Array.isArray(rows) ? rows : [];
  const counts = new Map<string, { label: string; sigungu: string; count: number }>();
  for (const row of list) {
    const label = (row.townLabel ?? "").trim() || "기타";
    const key = row.townKey || `${row.sigunguName ?? ""}:${label}`;
    const current = counts.get(key);
    if (current) {
      current.count += 1;
    } else {
      counts.set(key, { label, sigungu: (row.sigunguName ?? "").trim(), count: 1 });
    }
  }
  const labelCounts = new Map<string, number>();
  for (const value of counts.values()) {
    labelCounts.set(value.label, (labelCounts.get(value.label) ?? 0) + 1);
  }
  return [...counts.entries()].map(([key, value]) => ({
    key,
    label: (labelCounts.get(value.label) ?? 0) > 1 && value.sigungu ? `${value.sigungu} ${value.label}` : value.label,
    count: value.count,
  }));
}

/** 요약에 이름을 다 적는 읍면 수 — 넘으면 `외 N곳`으로 접는다 */
export const FIELD_SHEET_TOWN_PREVIEW = 6;

/**
 * 머리말의 동선 요약 — `동선 3곳 — 진천읍 12 · 덕산읍 6 · 생극면 4`
 * 한 읍면만 있는 목록에서는 비우고(null), 필터 줄만 두어 머리말을 늘리지 않는다.
 */
export function fieldSheetTownSummaryText(rows: readonly FieldSheetRow[]): string | null {
  const counts = fieldSheetTownCountsOf(rows);
  if (counts.length <= 1) return null;
  const head = counts.slice(0, FIELD_SHEET_TOWN_PREVIEW).map((town) => `${town.label} ${town.count}`);
  const rest = counts.length - head.length;
  const parts = rest > 0 ? [...head, `외 ${rest}곳`] : head;
  return `동선 ${counts.length}곳 — ${parts.join(" · ")}`;
}

/** 같은 읍면이 이만큼 이어질 때만 묶음 머리글을 둔다(한 건짜리 읍면은 지번 줄의 읍면으로 충분) */
export const FIELD_SHEET_TOWN_GROUP_MIN_ROWS = 2;

/** 줄마다 같은 읍면이 몇 건 이어지는지 (묶음 크기) */
function fieldSheetTownRunSizesOf(rows: readonly FieldSheetRow[]): number[] {
  const list = Array.isArray(rows) ? rows : [];
  const sizes = list.map(() => 0);
  let start = 0;
  for (let index = 1; index <= list.length; index += 1) {
    if (index === list.length || list[index].townKey !== list[start].townKey) {
      const size = index - start;
      for (let cursor = start; cursor < index; cursor += 1) sizes[cursor] = size;
      start = index;
    }
  }
  return sizes;
}

/** 점검표 한 페이지 안의 읍면 묶음 머리글 */
export interface FieldSheetTownGroup {
  /** `진천군 덕산읍` */
  label: string;
  /** 이 페이지 안 묶음의 첫 줄·끝 줄 번호 (목록 번호 그대로) */
  firstNo: number;
  lastNo: number;
  count: number;
  /** 앞 페이지에서 이어지는 묶음인가 */
  continued: boolean;
}

/** 묶음 머리글에 쓰는 이름 — `진천군 덕산읍` (`기타`는 그대로) */
export function fieldSheetTownGroupLabelOf(row: FieldSheetRow): string {
  const label = (row.townLabel ?? "").trim() || "기타";
  const sigungu = (row.sigunguName ?? "").trim();
  if (!sigungu || label === "기타") return label;
  return `${sigungu} ${label}`;
}

/**
 * 한 페이지의 읍면 묶음 머리글을 만든다.
 * 같은 읍면이 `FIELD_SHEET_TOWN_GROUP_MIN_ROWS`건 이상 이어지는 묶음만 넣고,
 * 페이지 첫 줄이 앞 페이지의 묶음과 이어지면 `continued: true`로 표시해 “(앞 페이지에서 이어짐)”을 붙인다.
 * `allRows`는 전체 목록(페이지 나누기 전) — 앞 줄을 찾아 이어짐을 판단한다. 없으면 이 페이지 안에서만 판단한다.
 */
export function fieldSheetTownGroupsOf(
  page: FieldSheetPage,
  allRows?: readonly FieldSheetRow[],
): FieldSheetTownGroup[] {
  const rows = Array.isArray(page?.rows) ? page.rows : [];
  const all = Array.isArray(allRows) && allRows.length > 0 ? allRows : rows;
  const groups: FieldSheetTownGroup[] = [];
  let start = 0;
  const closeRun = (end: number) => {
    const count = end - start;
    if (count <= 0) return;
    const first = rows[start];
    const previous = start > 0 ? rows[start - 1] : all[first.no - 2];
    const continued = Boolean(previous) && previous!.townKey === first.townKey;
    // 이 페이지 안에서 시작해 끝나는 한 건짜리 묶음은 지번 줄의 읍면으로 충분하다.
    if (!continued && count < FIELD_SHEET_TOWN_GROUP_MIN_ROWS) return;
    groups.push({
      label: fieldSheetTownGroupLabelOf(first),
      firstNo: first.no,
      lastNo: rows[end - 1].no,
      count,
      continued,
    });
  };
  for (let index = 1; index <= rows.length; index += 1) {
    if (index === rows.length || rows[index].townKey !== rows[start].townKey) {
      closeRun(index);
      start = index;
    }
  }
  return groups;
}

/** 묶음 머리글 문구 — `진천군 덕산읍 · 1–12번 (12건)` / 이어짐이면 `(앞 페이지에서 이어짐)`을 붙인다 */
export function fieldSheetTownGroupTextOf(group: FieldSheetTownGroup): string {
  const head = group.continued ? `${group.label} (앞 페이지에서 이어짐)` : group.label;
  const range = group.firstNo === group.lastNo ? `${group.firstNo}번` : `${group.firstNo}–${group.lastNo}번`;
  return `${head} · ${range} (${group.count}건)`;
}
