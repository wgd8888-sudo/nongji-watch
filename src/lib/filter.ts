import { M2_PER_PYEONG, NEIGHBORHOOD_USE_KEYWORDS, JIMOK_NAME } from "./constants";
import { normalizePnu } from "./pnu";
import type { BuildingRecord } from "./types";

export interface SmallFacilityFilter {
  minPlatAreaM2: number;
  maxPlatAreaM2: number;
}

export function m2ToPyeong(m2: number): number {
  return Math.round((m2 / M2_PER_PYEONG) * 10) / 10;
}

export function pyeongToM2(pyeong: number): number {
  return pyeong * M2_PER_PYEONG;
}

/** 근린생활시설(제1종/제2종) 여부 */
export function isNeighborhoodFacility(record: Pick<BuildingRecord, "mainUseName" | "detailUseName">): boolean {
  const text = `${record.mainUseName ?? ""} ${record.detailUseName ?? ""}`;
  return NEIGHBORHOOD_USE_KEYWORDS.some((keyword) => text.includes(keyword));
}

export function isWithinPlatArea(
  platAreaM2: number,
  { minPlatAreaM2, maxPlatAreaM2 }: SmallFacilityFilter,
): boolean {
  if (!Number.isFinite(platAreaM2) || platAreaM2 <= 0) return false;
  return platAreaM2 >= minPlatAreaM2 && platAreaM2 <= maxPlatAreaM2;
}

/**
 * 소규모 근린생활시설 선별: 근생 1·2종 + 대지면적 범위
 * 반환값에 사유를 담아 파이프라인 로그에서 탈락 이유를 확인할 수 있게 한다.
 */
export function classifySmallFacility(
  record: Pick<BuildingRecord, "mainUseName" | "detailUseName" | "platAreaM2">,
  filter: SmallFacilityFilter,
): { passed: boolean; reason: string } {
  if (!isNeighborhoodFacility(record)) {
    return { passed: false, reason: "근린생활시설 아님" };
  }
  if (!Number.isFinite(record.platAreaM2) || record.platAreaM2 <= 0) {
    return { passed: false, reason: "대지면적 정보 없음" };
  }
  if (record.platAreaM2 < filter.minPlatAreaM2) {
    return { passed: false, reason: `대지면적 ${record.platAreaM2}㎡ < 하한 ${filter.minPlatAreaM2}㎡` };
  }
  if (record.platAreaM2 > filter.maxPlatAreaM2) {
    return { passed: false, reason: `대지면적 ${record.platAreaM2}㎡ > 상한 ${filter.maxPlatAreaM2}㎡` };
  }
  return { passed: true, reason: "소규모 근린생활시설" };
}

export function filterSmallFacilities(
  records: BuildingRecord[],
  filter: SmallFacilityFilter,
): { passed: BuildingRecord[]; rejected: { record: BuildingRecord; reason: string }[] } {
  const passed: BuildingRecord[] = [];
  const rejected: { record: BuildingRecord; reason: string }[] = [];
  for (const record of records) {
    const verdict = classifySmallFacility(record, filter);
    if (verdict.passed) passed.push(record);
    else rejected.push({ record, reason: verdict.reason });
  }
  return { passed, rejected };
}

/** 지목 문자열/코드를 전·답·과로 정규화 */
export function normalizeJimok(raw: string | null | undefined): "전" | "답" | "과" | null {
  if (!raw) return null;
  const text = String(raw).trim();
  if (JIMOK_NAME[text]) return JIMOK_NAME[text];
  if (text.includes("전")) return "전";
  if (text.includes("답")) return "답";
  if (text.includes("과")) return "과";
  return null;
}

/** 인접 농지 필터: 지목(전·답·과) + 반경 + 자기 필지 제외 */
export function selectAdjacentFarmlands<T extends { pnu: string; jimok: string; distanceM: number }>(
  parcels: T[],
  sourcePnu: string | null,
  radiusM: number,
): T[] {
  const source = normalizePnu(sourcePnu);
  return parcels
    .filter((p) => normalizeJimok(p.jimok) !== null)
    .filter((p) => {
      const target = normalizePnu(p.pnu);
      if (!source || !target) return true;
      return target !== source;
    })
    // 거리 0 은 자기 필지가 아니라 "경계가 맞닿은 이웃 필지"다(자기 필지는 PNU 로 먼저 제외한다).
    .filter((p) => p.distanceM >= 0 && p.distanceM <= radiusM)
    .sort((a, b) => a.distanceM - b.distanceM);
}
