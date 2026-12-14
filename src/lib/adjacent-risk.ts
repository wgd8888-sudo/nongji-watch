/**
 * 인접 농지 위험 정황 — 인접 필지의 지목·거리·면적으로 현장 확인 우선순위를 더 좁힌다.
 *
 * 후보의 점수는 “인접 필지 수 · 전 포함”을 이미 반영하지만, 73건을 다 돌기 전에
 * “경계에 딱 붙은 곳”, “전(밭)이 바로 옆”, “1,000㎡ 넘는 큰 필지”처럼
 * 실제 불법전용 정황이 뚜렷한 후보만 골라 보고 싶은 요구가 있었다.
 *
 * - 여기서는 저장된 `farmlands`(팜맵 판독 · 연속지적도)만 읽는다. 추가 API 호출·과금 없음.
 * - 필터 값(`AdjacentFilter`)은 화면(대시보드·리포트)·내보내기(CSV·Markdown)에서 같이 쓴다.
 * - 순수 함수만 둔다(서버·브라우저 공용).
 */

import type { Candidate, FarmlandParcel } from "./types";
import { formatNumber } from "./format";

/** “초근접”으로 볼 최근접 거리(m) — 경계가 맞닿은 0m를 포함한다 */
export const ADJACENT_NEAR_M = 10;
/** “대규모”로 볼 필지 면적(㎡) */
export const ADJACENT_LARGE_M2 = 1000;
/** 경계가 맞닿은 것으로 볼 거리(m) — 지적도 판독값의 소수 오차를 허용한다 */
const TOUCHING_M = 0.5;

/** 인접 농지 필터 — 전(밭) 인접 / 경계·10m 이내 / 대규모 필지 */
export type AdjacentFilter = "jeon" | "near" | "large";

export interface AdjacentFilterOption {
  value: AdjacentFilter;
  label: string;
  hint: string;
  /** 파일 이름에 쓰는 짧은 꼬리표 */
  tag: string;
}

export const ADJACENT_FILTER_OPTIONS: readonly AdjacentFilterOption[] = [
  {
    value: "jeon",
    label: "전(밭)",
    hint: "인접 필지에 전(밭)이 있는 후보만 봅니다 — 성토·포장 전용 정황이 가장 잦은 지목입니다",
    tag: "전인접",
  },
  {
    value: "near",
    label: "경계 10m 이내",
    hint: "경계에 맞닿거나 10m 이내로 붙은 인접 필지가 있는 후보만 봅니다 — 대지 밖 주차·야적을 보기 쉽습니다",
    tag: "경계10m",
  },
  {
    value: "large",
    label: "대규모 1,000㎡↑",
    hint: "인접 필지 중 1,000㎡ 이상 큰 필지가 있는 후보만 봅니다 — 넘어오는 면적이 큰 곳부터 확인하세요",
    tag: "대규모",
  },
];

/** 후보 한 건의 인접 농지 정황 요약 */
export interface AdjacentProfile {
  /** 인접 필지 수(면적·거리 값이 잘못된 필지도 수에는 넣는다) */
  total: number;
  jeon: number;
  dap: number;
  gwa: number;
  /** 유효 면적 합계(㎡) */
  areaM2: number;
  /** 가장 가까운 필지 거리(m) — 값이 없으면 null */
  nearestM: number | null;
  /** 경계가 맞닿았는가(최근접 0m) */
  touching: boolean;
  /** 경계에 맞닿은 필지 수 */
  touchingCount: number;
  /** 경계에 맞닿은 필지 중 전(밭) 수 */
  touchingJeon: number;
  /** 초근접(경계 포함 10m 이내)인가 */
  near: boolean;
  /** 10m 이내 필지 수(경계 맞닿음 포함) */
  nearCount: number;
  /** 1,000㎡ 이상 필지 수 */
  largeCount: number;
  /** 가장 큰 필지 면적(㎡) */
  largestM2: number;
  /** 전(밭) 필지 면적 합계(㎡) */
  jeonAreaM2: number;
  /** 가장 가까운 전(밭) 필지 거리(m) — 전이 없으면 null */
  jeonNearestM: number | null;
}

function parcelsOf(candidate: Pick<Candidate, "farmlands"> | null | undefined): FarmlandParcel[] {
  const parcels = candidate?.farmlands;
  if (!Array.isArray(parcels)) return [];
  return parcels.filter((parcel): parcel is FarmlandParcel => Boolean(parcel) && typeof parcel === "object");
}

function areaOf(parcel: FarmlandParcel): number {
  const area = Number(parcel.areaM2);
  return Number.isFinite(area) && area > 0 ? area : 0;
}

function distanceOf(parcel: FarmlandParcel): number | null {
  const distance = Number(parcel.distanceM);
  return Number.isFinite(distance) && distance >= 0 ? distance : null;
}

/** 후보의 인접 농지 정황을 계산한다(저장된 필지만 사용 — 없는 자료를 지어내지 않는다) */
export function adjacentProfileOf(candidate: Pick<Candidate, "farmlands"> | null | undefined): AdjacentProfile {
  const parcels = parcelsOf(candidate);
  const profile: AdjacentProfile = {
    total: parcels.length,
    jeon: 0,
    dap: 0,
    gwa: 0,
    areaM2: 0,
    nearestM: null,
    touching: false,
    touchingCount: 0,
    touchingJeon: 0,
    near: false,
    nearCount: 0,
    largeCount: 0,
    largestM2: 0,
    jeonAreaM2: 0,
    jeonNearestM: null,
  };

  for (const parcel of parcels) {
    if (parcel.jimok === "전") profile.jeon += 1;
    else if (parcel.jimok === "답") profile.dap += 1;
    else if (parcel.jimok === "과") profile.gwa += 1;

    const area = areaOf(parcel);
    profile.areaM2 += area;
    if (area > profile.largestM2) profile.largestM2 = area;
    if (area >= ADJACENT_LARGE_M2) profile.largeCount += 1;
    if (parcel.jimok === "전") profile.jeonAreaM2 += area;

    const distance = distanceOf(parcel);
    if (distance !== null) {
      if (profile.nearestM === null || distance < profile.nearestM) profile.nearestM = distance;
      if (parcel.jimok === "전" && (profile.jeonNearestM === null || distance < profile.jeonNearestM)) {
        profile.jeonNearestM = distance;
      }
      if (distance <= TOUCHING_M) {
        profile.touchingCount += 1;
        if (parcel.jimok === "전") profile.touchingJeon += 1;
      }
      if (distance <= ADJACENT_NEAR_M) profile.nearCount += 1;
    }
  }

  profile.areaM2 = Math.round(profile.areaM2 * 10) / 10;
  profile.jeonAreaM2 = Math.round(profile.jeonAreaM2 * 10) / 10;
  profile.touching = profile.nearestM !== null && profile.nearestM <= TOUCHING_M;
  profile.near = profile.nearestM !== null && profile.nearestM <= ADJACENT_NEAR_M;

  return profile;
}

/** 후보가 필터를 통과하는가 (필터가 없으면 모두 통과 — 인접 자료가 없는 후보는 어떤 조건에도 걸리지 않는다) */
export function matchesAdjacentFilter(
  candidate: Pick<Candidate, "farmlands"> | null | undefined,
  filter: AdjacentFilter | null | undefined,
): boolean {
  if (!filter) return true;
  const profile = adjacentProfileOf(candidate);
  if (filter === "jeon") return profile.jeon > 0;
  if (filter === "near") return profile.near;
  if (filter === "large") return profile.largeCount > 0;
  return true;
}

/** URL·화면 상태의 값을 필터로 정리한다 (모르는 값은 null = 전체) */
export function parseAdjacentFilter(value: unknown): AdjacentFilter | null {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (text === "jeon" || text === "near" || text === "large") return text;
  return null;
}

export function adjacentFilterLabelOf(filter: AdjacentFilter | null | undefined): string | null {
  if (!filter) return null;
  return ADJACENT_FILTER_OPTIONS.find((option) => option.value === filter)?.label ?? null;
}

export function adjacentFilterTagOf(filter: AdjacentFilter | null | undefined): string | null {
  if (!filter) return null;
  return ADJACENT_FILTER_OPTIONS.find((option) => option.value === filter)?.tag ?? null;
}

/**
 * 정황 한 줄 요약 — `필지 3곳 · 전 2곳 · 경계 맞닿음 · 최대 2,340㎡`.
 * 인접 필지가 없으면 `인접 필지 없음`.
 */
export function adjacentProfileText(profile: AdjacentProfile): string {
  if (profile.total === 0) return "인접 필지 없음";
  const parts = [`필지 ${profile.total}곳`];
  if (profile.jeon > 0) parts.push(`전 ${profile.jeon}곳`);
  if (profile.touching) parts.push("경계 맞닿음");
  else if (profile.nearestM !== null) parts.push(`최근접 ${formatNumber(profile.nearestM, 0)}m`);
  if (profile.largestM2 > 0) parts.push(`최대 ${formatNumber(profile.largestM2)}㎡`);
  return parts.join(" · ");
}

/**
 * 위험 정황만 골라 짧게 — `경계 맞닿음 · 전 2곳 · 대규모 1곳`.
 * 눈에 띄는 정황이 없으면 null(배지를 그리지 않는다).
 */
export function adjacentRiskText(profile: AdjacentProfile): string | null {
  const parts: string[] = [];
  if (profile.touching) parts.push("경계 맞닿음");
  else if (profile.near && profile.nearestM !== null) {
    parts.push(`초근접 ${formatNumber(profile.nearestM, 0)}m`);
  }
  if (profile.jeon > 0) parts.push(`전 ${profile.jeon}곳`);
  if (profile.largeCount > 0) parts.push(`대규모 ${profile.largeCount}곳`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** 마우스를 올렸을 때 보여 줄 자세한 정황 (거리·면적·지목별 합계) */
export function adjacentProfileTitle(profile: AdjacentProfile): string {
  if (profile.total === 0) return "인접 농지: 반경 내 전·답·과 필지가 없습니다";
  const parts = [
    `인접 ${profile.total}필지 (전 ${profile.jeon} · 답 ${profile.dap} · 과 ${profile.gwa})`,
    `합계 ${formatNumber(profile.areaM2, 1)}㎡`,
  ];
  if (profile.nearestM !== null) {
    parts.push(
      profile.touching
        ? "최근접 0m (경계 맞닿음)"
        : `최근접 ${formatNumber(profile.nearestM, 0)}m${profile.near ? " (10m 이내)" : ""}`,
    );
  }
  if (profile.jeonNearestM !== null && profile.jeon > 0) {
    parts.push(`전 최근접 ${formatNumber(profile.jeonNearestM, 0)}m`);
  }
  if (profile.largestM2 > 0) parts.push(`최대 필지 ${formatNumber(profile.largestM2)}㎡`);
  if (profile.largeCount > 0) parts.push(`1,000㎡↑ ${profile.largeCount}곳`);
  return parts.join(" · ");
}

/**
 * 현장 리포트·민원 초안에 넣을 구체 수치 — `경계에 맞닿은 인접 필지 4곳 (그중 전 3곳)` 처럼
 * “무엇을 얼마나 확인해야 하는지”를 숫자로 남긴다.
 *
 * 저장된 필지 값을 그대로 세므로, 자료가 없으면 빈 배열이다(수치를 지어내지 않는다).
 */
export function adjacentRiskFactsOf(profile: AdjacentProfile): string[] {
  if (profile.total === 0) return [];
  const facts: string[] = [];

  if (profile.touchingCount > 0) {
    facts.push(
      `경계에 맞닿은 인접 필지 ${profile.touchingCount}곳${
        profile.touchingJeon > 0 ? ` (그중 전 ${profile.touchingJeon}곳)` : ""
      }`,
    );
  } else if (profile.nearCount > 0 && profile.nearestM !== null) {
    facts.push(`경계 10m 이내 인접 필지 ${profile.nearCount}곳 (최근접 ${formatNumber(profile.nearestM, 0)}m)`);
  }

  if (profile.jeon > 0) {
    facts.push(`전(밭) ${profile.jeon}곳 · 합계 ${formatNumber(profile.jeonAreaM2, 1)}㎡`);
  }
  if (profile.largeCount > 0) {
    facts.push(
      `1,000㎡ 이상 큰 필지 ${profile.largeCount}곳 (최대 ${formatNumber(profile.largestM2)}㎡)`,
    );
  }

  return facts;
}

/** 필터별 후보 수 — 화면 칩 옆 숫자 (같은 목록을 세 번 훑지 않게 정황을 한 번만 계산한다) */
export function adjacentFilterCounts(
  candidates: readonly Pick<Candidate, "farmlands">[],
): Record<AdjacentFilter, number> {
  const counts: Record<AdjacentFilter, number> = { jeon: 0, near: 0, large: 0 };
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    if (!candidate) continue;
    const profile = adjacentProfileOf(candidate);
    if (profile.jeon > 0) counts.jeon += 1;
    if (profile.near) counts.near += 1;
    if (profile.largeCount > 0) counts.large += 1;
  }
  return counts;
}
