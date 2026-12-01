import type { Candidate } from "../types";
import { GRADE_LABEL, DATA_STATUS_LABEL, LAND_SOURCE_LABEL } from "../constants";
import { resolveDisplayName } from "../display-name";
import { VEHICLE_TIER_TEXT, priorityGroupOf, priorityReasonOf, vehicleProfileOf } from "../priority";

export const CSV_COLUMNS = [
  "순번",
  "등급",
  "점수",
  "차량유입",
  "차량유입업종",
  "정렬단계",
  "정렬근거",
  "시군구",
  "법정동",
  "지번",
  "주소",
  "상호",
  "대표상호",
  "주용도",
  "세부용도",
  "인허가구분",
  "인허가일",
  "대지면적(㎡)",
  "대지면적(평)",
  "연면적(㎡)",
  "연면적/대지",
  "인접농지수",
  "농지출처",
  "전",
  "답",
  "과",
  "최근접거리(m)",
  "지도검증",
  "지도장소명",
  "PNU",
  "최초수집",
  "최근수집",
  "수집횟수",
] as const;

/** CSV 셀 이스케이프 (쉼표·따옴표·개행) */
export function escapeCsvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function candidateToRow(candidate: Candidate, index: number): string[] {
  const vehicle = vehicleProfileOf(candidate);
  const group = priorityGroupOf(candidate);
  return [
    String(index + 1),
    GRADE_LABEL[candidate.score.grade],
    String(candidate.score.score),
    VEHICLE_TIER_TEXT[vehicle.tier],
    vehicle.sector ?? "",
    `${group + 1}단계`,
    priorityReasonOf(candidate),
    candidate.sigunguName,
    candidate.legalDongName,
    candidate.jibun,
    candidate.address,
    candidate.buildingName,
    resolveDisplayName(candidate).name,
    candidate.mainUseName,
    candidate.detailUseName ?? "",
    candidate.permitType,
    candidate.permitDate,
    String(candidate.platAreaM2),
    candidate.platAreaPyeong.toFixed(1),
    String(candidate.totalFloorAreaM2),
    candidate.platAreaM2 > 0 ? (candidate.totalFloorAreaM2 / candidate.platAreaM2).toFixed(2) : "",
    String(candidate.farmlandStats.total),
    candidate.landSource ? LAND_SOURCE_LABEL[candidate.landSource] : "",
    String(candidate.farmlandStats.jeon),
    String(candidate.farmlandStats.dap),
    String(candidate.farmlandStats.gwa),
    candidate.farmlandStats.nearestM !== null ? String(candidate.farmlandStats.nearestM) : "",
    DATA_STATUS_LABEL[candidate.poi.status],
    candidate.poi.primaryName ?? "",
    candidate.pnu ?? "",
    candidate.firstSeenAt.slice(0, 10),
    candidate.lastSeenAt.slice(0, 10),
    String(candidate.seenCount),
  ];
}

export function buildCsv(candidates: Candidate[], options: { bom?: boolean } = {}): string {
  const { bom = true } = options;
  const lines = [CSV_COLUMNS.join(",")];
  candidates.forEach((candidate, index) => {
    lines.push(candidateToRow(candidate, index).map(escapeCsvCell).join(","));
  });
  const body = lines.join("\r\n");
  return bom ? `\uFEFF${body}` : body;
}

export function csvFileName(baseDate: string): string {
  return `농지법_위반_후보_${baseDate.replace(/-/g, "")}.csv`;
}
