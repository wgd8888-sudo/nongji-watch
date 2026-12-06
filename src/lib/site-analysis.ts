import { formatNumber } from "./format";

/**
 * 대지 여유 분석 (건폐율 · 여유면적 · 주차 수용 추정)
 *
 * 농지 무단 주차·야적은 **대지 안에서 차를 세울 자리가 모자랄 때** 경계 밖으로 넘어가면서 생긴다.
 *  - 건폐율 = 건축면적 / 대지면적 → 대지 중 건물이 차지하지 않는 땅(여유면적)의 비율
 *  - 여유면적 / 30㎡ = 대지 안에서 수용 가능한 주차 대수(주차면 + 통로 기준)
 * 이 값은 점수·판정이 아니라 **현장에서 비교할 기준값**이다. 실제 위반 여부는 현장 확인과
 * 관할 행정청의 사실관계 확인으로만 정해진다.
 *
 * 순수 함수만 두어 스코어링(`scoring.ts`)·현장 리포트(`field-report.ts`)·화면이 같은 계산을 쓴다.
 * 값이 없거나 깨진 문서(대지 0·NaN, 건축면적 > 대지면적, 옛 문서의 건축면적 누락)에서도
 * 예외 없이 `valid: false`로 돌려주어 점수가 0으로 무너지지 않게 한다.
 */

/** 주차 1대당 필요한 면적(주차면 + 통로) — 여유면적으로 수용 대수를 가늠하는 기준 */
export const PARKING_AREA_PER_CAR_M2 = 30;

/** 대지 여유 등급 — 건폐율 구간으로 나눈 현장 확인 관점의 표현 */
export type SiteOpenLevel = "tight" | "limited" | "balanced" | "open";

export const SITE_OPEN_LEVEL_LABEL: Record<SiteOpenLevel, string> = {
  tight: "대지 여유 매우 적음",
  limited: "대지 여유 적음",
  balanced: "대지 여유 보통",
  open: "대지 여유 넓음",
};

export interface SiteOpenInput {
  platAreaM2?: number | null;
  buildingAreaM2?: number | null;
}

export interface SiteAnalysis {
  /** 계산 가능 여부 — false 면 나머지 값은 0이고 화면·점수는 ‘정보 없음’으로 다룬다 */
  valid: boolean;
  /**
   * 건축면적을 실제로 받았는가.
   * 옛 문서·미확인 건은 false 이며, 이때 여유면적은 대지 전체로 계산하지만
   * 건폐율 기반 가점은 주지 않는다(모르는 값을 0으로 단정하지 않기 위해).
   */
  footprintKnown: boolean;
  platAreaM2: number;
  /** 건축면적(대지면적을 넘는 값은 대지면적으로 보정) */
  footprintM2: number;
  /** 대지 − 건축면적 = 주차·야적으로 쓸 수 있는 여유면적 ㎡ */
  openAreaM2: number;
  /** 건폐율 0~1 */
  coverageRatio: number;
  /** 건폐율 % (소수 1자리) */
  coveragePercent: number;
  /** 여유면적으로 수용 가능한 주차 대수 (30㎡/대, 내림) */
  cars: number;
  /** 등급 (무효면 null) */
  level: SiteOpenLevel | null;
  levelLabel: string | null;
  /** 산출 근거 한 줄 */
  basis: string;
  /** 현장에서 차량 수와 비교할 기준 한 줄 */
  parkingNote: string;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** 건폐율 구간 → 여유 등급 (0.7 이상은 주차 여유가 거의 없다) */
export function siteOpenLevelOf(coverageRatio: number): SiteOpenLevel {
  if (coverageRatio >= 0.7) return "tight";
  if (coverageRatio >= 0.5) return "limited";
  if (coverageRatio >= 0.3) return "balanced";
  return "open";
}

const EMPTY_SITE: SiteAnalysis = {
  valid: false,
  footprintKnown: false,
  platAreaM2: 0,
  footprintM2: 0,
  openAreaM2: 0,
  coverageRatio: 0,
  coveragePercent: 0,
  cars: 0,
  level: null,
  levelLabel: null,
  basis: "대지면적·건축면적 정보 없음 — 건폐율·여유면적 미산출",
  parkingNote: "대지 경계와 주차 위치를 지적도에 표시해 두기",
};

/** 후보의 대지 여유(건폐율·여유면적·주차 수용 추정)를 안전하게 계산한다. */
export function siteAnalysisOf(input: SiteOpenInput | null | undefined): SiteAnalysis {
  const plat = Number(input?.platAreaM2);
  if (!Number.isFinite(plat) || plat <= 0) return EMPTY_SITE;

  const rawBuilding = Number(input?.buildingAreaM2);
  const hasFootprint = Number.isFinite(rawBuilding) && rawBuilding > 0;
  const footprint = hasFootprint ? Math.min(rawBuilding, plat) : 0;
  const open = Math.max(0, plat - footprint);
  const coverageRatio = footprint / plat;
  const cars = Math.floor(open / PARKING_AREA_PER_CAR_M2);
  const level = hasFootprint ? siteOpenLevelOf(coverageRatio) : null;

  return {
    valid: true,
    footprintKnown: hasFootprint,
    platAreaM2: plat,
    footprintM2: footprint,
    openAreaM2: round1(open),
    coverageRatio,
    coveragePercent: round1(coverageRatio * 100),
    cars,
    level,
    levelLabel: level ? SITE_OPEN_LEVEL_LABEL[level] : null,
    basis: hasFootprint
      ? `대지 ${formatNumber(plat, 1)}㎡ − 건축면적 ${formatNumber(footprint, 1)}㎡ = 여유 ${formatNumber(
          open,
          1,
        )}㎡ → 약 ${cars}대 (${PARKING_AREA_PER_CAR_M2}㎡/대 기준) · 건폐율 ${round1(coverageRatio * 100)}%`
      : `대지 ${formatNumber(plat, 1)}㎡ = 여유 ${formatNumber(open, 1)}㎡ → 약 ${cars}대 (${
          PARKING_AREA_PER_CAR_M2
        }㎡/대 기준) · 건축면적 미확인으로 건폐율 미산출`,
    parkingNote:
      cars > 0
        ? `대지 안 수용 추정 ${cars}대 — 이보다 많은 차량이면 인접 농지 주차를 의심`
        : "대지 안 주차 여유가 거의 없음 — 대지 밖 주차는 어느 필지인지 먼저 확인",
  };
}
