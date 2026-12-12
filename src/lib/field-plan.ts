/**
 * 현장 방문 동선 — 후보를 읍면(법정동 상위) 단위로 묶어, 한 번 나가서 여러 건을 볼 수 있게 정리한다.
 *
 * - 지금 목록을 `읍면`으로 묶어 `미확인 N건 · 최고 N점`을 보여 주고, 미확인이 많은 곳부터 앞에 둔다.
 *   (진천읍 13건·대소읍 11건처럼 한 동네에 몰려 있는 후보를 따로 찾아다니지 않게)
 * - 각 후보의 현장 상태를 `미확인 / 체크만 / 방문` 3단계로 나눈다.
 *   체크만 한 기록은 아직 현장에 가지 않은 것이므로 “미확인”으로 남긴다.
 * - 정렬은 화면과 내보내기가 같은 규칙을 쓰도록 여기에 모은다(미확인·고득점 / 점수 높은 순).
 * - 서버 호출·과금 없음: 순수 함수만 둔다. 방문 기록은 브라우저(`localStorage`)에서 넘겨받는다.
 */

import type { Candidate } from "./types";
import { hasVisitRecord, type FieldNote, type FieldNotes } from "./field-notes";
import { hasFieldVisit, type FieldRecordMap } from "./field-export";

/** 후보 한 건의 현장 상태 — 방문 흔적 없음 / 체크만 / 방문 */
export type FieldVisitState = "unvisited" | "checked" | "visited";

/**
 * 현장 상태 판정.
 * - 기록이 없거나 비었으면 `unvisited`
 * - 방문일·동시 주차·메모·현장 사진이 있으면 `visited`
 * - 체크리스트만 체크했으면 `checked` (현장에 가지 않고도 누를 수 있으므로 방문으로 보지 않는다)
 */
export function fieldVisitStateOf(note: FieldNote | null | undefined): FieldVisitState {
  if (!note) return "unvisited";
  if (hasVisitRecord(note)) return "visited";
  return note.checkedKeys.length > 0 ? "checked" : "unvisited";
}

export const FIELD_VISIT_STATE_LABEL: Record<FieldVisitState, string> = {
  unvisited: "미확인",
  checked: "체크만",
  visited: "방문",
};

/** 읍면 묶음의 식별 정보 (지역·이름) */
export interface TownInfo {
  /** URL·필터에 쓰는 키 — `시군구코드:읍면이름` (이름을 못 찾으면 `시군구코드:#법정동코드앞8자리`) */
  key: string;
  /** 화면에 쓰는 이름 — 읍면 이름, 못 찾으면 법정동(리) 이름 */
  label: string;
  sigunguName: string;
}

const TOWN_SUFFIX = /(읍|면)$/;

/**
 * 후보가 속한 읍면을 찾는다.
 *
 * 후보 문서의 `legalDongName`은 리 이름(`용몽리`)이라, 주소(`충청북도 진천군 덕산읍 용몽리 379번지`)에서
 * 리 바로 앞의 읍·면 토큰을 꺼내 쓴다. 도시 지역(`서울 강서구 가양동`)은 리 앞이 구라서 동 이름을 그대로 쓴다.
 * 주소가 비었거나 리 이름이 없으면 법정동코드 앞 8자리(시군구+읍면)로 묶어 같은 동네끼리라도 붙여 둔다.
 */
export function townOf(
  candidate: Pick<Candidate, "address" | "legalDongName" | "legalDongCode" | "sigunguCode" | "sigunguName">,
): TownInfo {
  const sigunguName = (candidate.sigunguName ?? "").trim();
  const legalDong = (candidate.legalDongName ?? "").trim();
  const tokens = (candidate.address ?? "").trim().split(/\s+/).filter(Boolean);

  let label = "";
  if (legalDong) {
    const index = tokens.findIndex((token) => token === legalDong || token.startsWith(legalDong));
    if (index > 0 && TOWN_SUFFIX.test(tokens[index - 1])) {
      label = tokens[index - 1];
    } else if (index === -1) {
      // 주소에 리 이름이 없으면 주소에서 처음 나오는 읍·면을 쓴다.
      label = tokens.find((token) => TOWN_SUFFIX.test(token)) ?? "";
    }
  } else {
    label = tokens.find((token) => TOWN_SUFFIX.test(token)) ?? "";
  }
  // 리 이름이 있으면 읍면을 못 찾아도 리로 묶는다(빈 이름으로 뭉뚱그리지 않는다).
  if (!label) label = legalDong;

  const codePrefix = (candidate.legalDongCode ?? "").trim().slice(0, 8);
  const key = label
    ? `${candidate.sigunguCode}:${label}`
    : `${candidate.sigunguCode}:#${codePrefix || "unknown"}`;

  return { key, label: label || "기타", sigunguName };
}

/** 후보의 읍면 키 (`시군구코드:읍면이름`) */
export function townKeyOf(
  candidate: Pick<Candidate, "address" | "legalDongName" | "legalDongCode" | "sigunguCode" | "sigunguName">,
): string {
  return townOf(candidate).key;
}

/** 읍면 키에서 화면에 쓸 이름만 꺼낸다 (`43750:덕산읍` → `덕산읍`) */
export function townLabelOfKey(key: string): string {
  const text = String(key ?? "").trim();
  if (!text) return "";
  const index = text.indexOf(":");
  if (index === -1) return text;
  const name = text.slice(index + 1).trim();
  if (!name || name.startsWith("#")) return "기타";
  return name;
}

/** 파일 이름에 쓸 수 있게 읍면 이름을 정리한다 (`덕산읍` → `덕산읍`) */
export function townFileNameTag(label: string): string {
  return String(label ?? "").replace(/[\\/:*?"<>|\s]+/g, "");
}

/** 동선(읍면) 묶음 하나 */
export interface VisitPlanGroup {
  key: string;
  /** 화면에 보여 줄 이름 (같은 이름의 읍면이 두 시군구에 있으면 `진천군 덕산읍` 처럼 시군구를 붙인다) */
  label: string;
  sigunguName: string;
  /** 이 묶음의 후보 수 */
  total: number;
  /** 방문 흔적이 없는 후보 수 (체크만 한 후보 포함) */
  unvisited: number;
  /** 체크리스트만 체크한 후보 수 (미확인에 포함) */
  checked: number;
  /** 방문 기록이 있는 후보 수 */
  visited: number;
  /** 묶음 안 최고 점수 */
  topScore: number;
  /** 아직 안 간 후보 중 최고 점수 */
  unvisitedTopScore: number;
  /** 묶음 안에서 가장 최근 방문일 (`YYYY-MM-DD`, 없으면 null) */
  lastVisitDate: string | null;
}

function scoreOf(candidate: Candidate): number {
  const score = candidate.score?.score;
  return typeof score === "number" && Number.isFinite(score) ? score : 0;
}

function visitDateOf(note: FieldNote | undefined): string | null {
  const value = note?.visitDate;
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? value.trim() : null;
}

/**
 * 후보 목록을 읍면으로 묶는다.
 * 순서: 미확인 많은 곳 → 미확인 최고점 높은 곳 → 묶음 최고점 높은 곳 → 이름 순.
 * (모두 확인한 묶음은 뒤로 밀려 오늘 갈 곳이 먼저 보인다)
 */
export function visitPlanGroupsOf(candidates: readonly Candidate[], notes: FieldNotes): VisitPlanGroup[] {
  const list = Array.isArray(candidates) ? candidates : [];
  const byKey = new Map<string, { group: VisitPlanGroup; labels: Set<string>; sigunguNames: Set<string> }>();

  for (const candidate of list) {
    if (!candidate || typeof candidate !== "object") continue;
    const town = townOf(candidate);
    const existing = byKey.get(town.key);
    const state = fieldVisitStateOf(notes?.[candidate.id]);
    const score = scoreOf(candidate);
    const visitDate = visitDateOf(notes?.[candidate.id]);

    if (!existing) {
      byKey.set(town.key, {
        group: {
          key: town.key,
          label: town.label,
          sigunguName: town.sigunguName,
          total: 1,
          unvisited: state === "visited" ? 0 : 1,
          checked: state === "checked" ? 1 : 0,
          visited: state === "visited" ? 1 : 0,
          topScore: score,
          unvisitedTopScore: state === "visited" ? 0 : score,
          lastVisitDate: state === "visited" ? visitDate : null,
        },
        labels: new Set([town.label]),
        sigunguNames: new Set([town.sigunguName]),
      });
      continue;
    }

    const group = existing.group;
    group.total += 1;
    if (state === "visited") group.visited += 1;
    else group.unvisited += 1;
    if (state === "checked") group.checked += 1;
    group.topScore = Math.max(group.topScore, score);
    if (state !== "visited") group.unvisitedTopScore = Math.max(group.unvisitedTopScore, score);
    if (state === "visited" && visitDate) {
      if (!group.lastVisitDate || visitDate > group.lastVisitDate) group.lastVisitDate = visitDate;
    }
    existing.labels.add(town.label);
    existing.sigunguNames.add(town.sigunguName);
  }

  const groups = [...byKey.values()].map((entry) => entry.group);
  // 같은 이름의 읍면(예: 두 시군구의 `읍내리` 묶음)은 시군구를 붙여 구분한다.
  const labelCount = new Map<string, number>();
  for (const group of groups) labelCount.set(group.label, (labelCount.get(group.label) ?? 0) + 1);
  for (const group of groups) {
    if ((labelCount.get(group.label) ?? 0) > 1 && group.sigunguName) {
      group.label = `${group.sigunguName} ${group.label}`;
    }
  }

  return groups.sort((a, b) => {
    if (a.unvisited !== b.unvisited) return b.unvisited - a.unvisited;
    if (a.unvisitedTopScore !== b.unvisitedTopScore) return b.unvisitedTopScore - a.unvisitedTopScore;
    if (a.topScore !== b.topScore) return b.topScore - a.topScore;
    return a.label.localeCompare(b.label, "ko");
  });
}

/** 묶음 칩에 붙는 짧은 표기 — `미확인 5/6` · 모두 확인했으면 `확인 완료` */
export function visitPlanChipText(group: VisitPlanGroup): string {
  if (group.unvisited <= 0) return "확인 완료";
  return `미확인 ${group.unvisited}/${group.total}`;
}

/** 묶음 칩에 마우스를 올렸을 때 보여 줄 설명 */
export function visitPlanGroupTitle(group: VisitPlanGroup): string {
  const parts = [`${group.sigunguName} ${group.label}`.trim()];
  parts.push(`후보 ${group.total}건`);
  parts.push(`미확인 ${group.unvisited}건`);
  if (group.checked > 0) parts.push(`체크만 ${group.checked}건`);
  if (group.visited > 0) parts.push(`방문 ${group.visited}건`);
  parts.push(`최고 ${group.topScore}점`);
  if (group.lastVisitDate) parts.push(`최근 방문 ${group.lastVisitDate}`);
  return parts.join(" · ");
}

/**
 * 동선 요약 한 줄 — `동선 15곳 · 미확인 72건 — 진천읍 13건부터`.
 * 묶음이 없으면 null(빈 목록에는 동선 줄을 그리지 않는다).
 */
export function visitPlanSummaryText(groups: readonly VisitPlanGroup[]): string | null {
  const list = Array.isArray(groups) ? groups : [];
  if (list.length === 0) return null;
  const unvisited = list.reduce((sum, group) => sum + group.unvisited, 0);
  const head = `동선 ${list.length}곳 · 미확인 ${unvisited}건`;
  const first = list.find((group) => group.unvisited > 0);
  if (!first) return `${head} — 모두 확인했습니다`;
  return `${head} — ${first.label} ${first.unvisited}건부터`;
}

/** 동선 필터 값을 키 목록으로 정리한다 (URL `dong` 파라미터·화면 상태 공용) */
export function parseTownKeys(value: unknown): string[] {
  const raw = Array.isArray(value) ? value.join(",") : typeof value === "string" ? value : "";
  const keys = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return [...new Set(keys)];
}

/** 후보 1건이 선택한 동선(읍면) 필터를 통과하는가 (선택이 없으면 모두 통과) */
export function matchesTownFilter(candidate: Candidate, townKeys: readonly string[]): boolean {
  if (!Array.isArray(townKeys) || townKeys.length === 0) return true;
  return townKeys.includes(townKeyOf(candidate));
}

/** 현장 목록 정렬 방식 */
export type FieldSortMode = "priority" | "unvisited" | "score";

export const FIELD_SORT_OPTIONS: readonly { value: FieldSortMode; label: string; hint: string }[] = [
  {
    value: "priority",
    label: "기본 우선순위",
    hint: "실영업 검증 + 차량유입 높은 업종 → 검증 일반 → 수동 확인 순서입니다",
  },
  {
    value: "unvisited",
    label: "미확인 · 고득점",
    hint: "아직 가지 않은 후보를 점수 높은 순으로 먼저 보여 줍니다(체크만 한 후보 포함)",
  },
  { value: "score", label: "점수 높은 순", hint: "현장 기록과 무관하게 점수만 높은 순으로 봅니다" },
];

export function parseFieldSortMode(value: unknown): FieldSortMode {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (text === "unvisited") return "unvisited";
  if (text === "score") return "score";
  return "priority";
}

export function fieldSortLabelOf(mode: FieldSortMode): string {
  return FIELD_SORT_OPTIONS.find((option) => option.value === mode)?.label ?? FIELD_SORT_OPTIONS[0].label;
}

/**
 * 현장 목록 정렬 (원본 배열은 건드리지 않는다).
 * - `priority`: 들어온 순서(저장소가 이미 우선순위로 정렬) 그대로
 * - `unvisited`: 방문 기록 없는 후보 먼저, 같은 안에서는 점수 높은 순
 * - `score`: 점수 높은 순
 * 같은 값끼리는 원래 순서를 지킨다(안정 정렬).
 */
export function sortCandidatesForField<T extends Candidate>(
  candidates: readonly T[],
  notes: FieldNotes,
  mode: FieldSortMode,
): T[] {
  const list = Array.isArray(candidates) ? candidates : [];
  if (mode === "priority") return [...list];

  const indexed = list.map((candidate, index) => ({ candidate, index }));
  indexed.sort((a, b) => {
    if (mode === "unvisited") {
      const rankA = fieldVisitStateOf(notes?.[a.candidate.id]) === "visited" ? 1 : 0;
      const rankB = fieldVisitStateOf(notes?.[b.candidate.id]) === "visited" ? 1 : 0;
      if (rankA !== rankB) return rankA - rankB;
    }
    const scoreDiff = scoreOf(b.candidate) - scoreOf(a.candidate);
    if (scoreDiff !== 0) return scoreDiff;
    return a.index - b.index;
  });
  return indexed.map((entry) => entry.candidate);
}

/**
 * 내보내기(CSV·Markdown)용 정렬 — 화면과 같은 순서로 파일이 나오게 한다.
 * 서버는 브라우저 기록을 모르므로, 화면이 보낸 현장 기록 요약(`records`)으로 방문 여부만 판단한다.
 * (기록을 못 받는 GET 요청에서는 모두 미확인이라 `unvisited`는 점수 순과 같아진다)
 */
export function sortCandidatesForExport<T extends Candidate>(
  candidates: readonly T[],
  mode: FieldSortMode,
  records?: FieldRecordMap | null,
): T[] {
  const list = Array.isArray(candidates) ? candidates : [];
  if (mode === "priority") return [...list];

  const indexed = list.map((candidate, index) => ({ candidate, index }));
  indexed.sort((a, b) => {
    if (mode === "unvisited") {
      const rankA = hasFieldVisit(records?.[a.candidate.id]) ? 1 : 0;
      const rankB = hasFieldVisit(records?.[b.candidate.id]) ? 1 : 0;
      if (rankA !== rankB) return rankA - rankB;
    }
    const scoreDiff = scoreOf(b.candidate) - scoreOf(a.candidate);
    if (scoreDiff !== 0) return scoreDiff;
    return a.index - b.index;
  });
  return indexed.map((entry) => entry.candidate);
}
