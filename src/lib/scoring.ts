import type { DataStatus, FarmlandParcel, PoiSummary, ScoreFactor, ScoreResult } from "./types";
import { normalizeJimok } from "./filter";

export interface ScoreInput {
  poi: Pick<PoiSummary, "matchedCount" | "status">;
  platAreaM2: number;
  totalFloorAreaM2: number;
  farmlands: Pick<FarmlandParcel, "jimok" | "distanceM">[];
  /** 인접 농지 조회 상태 — 미연동(unconfigured)이면 점수 산출 근거에 그렇게 표시한다. */
  landStatus?: DataStatus;
}

const MAX = {
  poi: 30,
  density: 25,
  farmlandCount: 25,
  riceField: 20,
} as const;

/** 지도 장소 매칭 수 → 가점 (0/1/2/3+) */
export function poiPoints(matchedCount: number): number {
  if (!Number.isFinite(matchedCount) || matchedCount <= 0) return 0;
  if (matchedCount === 1) return 12;
  if (matchedCount === 2) return 22;
  return MAX.poi;
}

/** 연면적/대지면적 비율 → 가점 (소규모 부지에 과밀한 상업시설일수록 높음) */
export function densityPoints(platAreaM2: number, totalFloorAreaM2: number): { points: number; ratio: number } {
  if (!Number.isFinite(platAreaM2) || platAreaM2 <= 0) return { points: 0, ratio: 0 };
  if (!Number.isFinite(totalFloorAreaM2) || totalFloorAreaM2 <= 0) return { points: 0, ratio: 0 };
  const ratio = totalFloorAreaM2 / platAreaM2;
  if (ratio >= 2.5) return { points: 25, ratio };
  if (ratio >= 1.5) return { points: 21, ratio };
  if (ratio >= 1.0) return { points: 16, ratio };
  if (ratio >= 0.6) return { points: 10, ratio };
  return { points: 4, ratio };
}

/** 인접 전·답·과 필지 수 → 가점 */
export function farmlandCountPoints(count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  if (count === 1) return 9;
  if (count === 2) return 15;
  if (count === 3) return 20;
  return MAX.farmlandCount;
}

/** 전(밭) 포함 여부 가중치: 전 > 답 > 과 */
export function riceFieldPoints(jimoks: (string | null | undefined)[]): { points: number; types: string[]; best: string | null } {
  const normalized = jimoks
    .map((j) => normalizeJimok(j ?? null))
    .filter((j): j is "전" | "답" | "과" => j !== null);
  const types = Array.from(new Set(normalized));
  if (types.includes("전")) return { points: MAX.riceField, types, best: "전" };
  if (types.includes("답")) return { points: 12, types, best: "답" };
  if (types.includes("과")) return { points: 6, types, best: "과" };
  return { points: 0, types, best: null };
}

export function gradeOf(score: number): ScoreResult["grade"] {
  if (score >= 70) return "high";
  if (score >= 45) return "medium";
  return "low";
}

/**
 * 우선순위 스코어 (0~100)
 * 가중치: 지도 매칭 30 + 밀도 25 + 인접 필지 수 25 + 전 포함 20
 * 순수 함수 — 외부 상태/IO 없음.
 */
export function scoreCandidate(input: ScoreInput): ScoreResult {
  const farmlands = input.farmlands ?? [];
  const total = farmlands.length;

  const poiPts = poiPoints(input.poi?.matchedCount ?? 0);
  const { points: densityPts, ratio } = densityPoints(input.platAreaM2, input.totalFloorAreaM2);
  const countPts = farmlandCountPoints(total);
  const rice = riceFieldPoints(farmlands.map((f) => f.jimok));

  const nearest = total > 0 ? Math.min(...farmlands.map((f) => f.distanceM)) : null;
  const landUnqueried = input.landStatus === "unconfigured" || input.landStatus === "api_error";
  const landLabel =
    input.landStatus === "unconfigured"
      ? "인접 농지 소스 미연동으로 미조회"
      : input.landStatus === "api_error"
        ? "인접 농지 조회 실패로 미확인"
        : null;
  const pendingNote =
    input.landStatus === "pending" ? "인접 농지 수집 대기(팜맵 조회 전) — 0점 처리" : null;

  const factors: ScoreFactor[] = [
    {
      key: "poi",
      label: "지도 장소 매칭",
      points: poiPts,
      maxPoints: MAX.poi,
      detail: `지도에서 확인된 장소 ${input.poi?.matchedCount ?? 0}곳 (검증 상태: ${input.poi?.status ?? "manual_needed"})`,
    },
    {
      key: "density",
      label: "대지면적 대비 연면적",
      points: densityPts,
      maxPoints: MAX.density,
      detail:
        ratio > 0
          ? `연면적 ${Math.round(input.totalFloorAreaM2)}㎡ / 대지 ${Math.round(input.platAreaM2)}㎡ = ${ratio.toFixed(2)}배`
          : "면적 정보 부족",
    },
    {
      key: "farmlandCount",
      label: "인접 농지 필지 수",
      points: countPts,
      maxPoints: MAX.farmlandCount,
      detail: pendingNote
        ? pendingNote
        : landUnqueried
        ? `${landLabel} — 0점 처리 (확인 전이므로 낮게 잡음)`
        : total > 0
          ? `전·답·과 ${total}필지 (최근접 ${nearest !== null ? `${nearest}m` : "-"})`
          : `반경 내 전·답·과 필지 없음`,
    },
    {
      key: "riceField",
      label: "전(밭) 포함 가중",
      points: rice.points,
      maxPoints: MAX.riceField,
      detail: pendingNote
        ? pendingNote
        : landUnqueried
        ? `${landLabel} — 0점 처리`
        : rice.best
          ? `인접 지목: ${rice.types.join("·")}`
          : "인접 지목 없음",
    },
  ];

  const score = factors.reduce((sum, f) => sum + f.points, 0);

  return { score, grade: gradeOf(score), factors };
}
