import type { Candidate } from "../types";
import { GRADE_LABEL, DATA_STATUS_LABEL, LAND_SOURCE_LABEL } from "../constants";
import { resolveDisplayName } from "../display-name";
import { candidateMapLinks, parcelMapLinks } from "../map-links";
import { candidateCoordinate, coordPointText } from "../coords";
import { VEHICLE_TIER_TEXT, priorityGroupOf, priorityReasonOf, vehicleProfileOf } from "../priority";
import { siteAnalysisOf } from "../site-analysis";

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
  "건폐율(%)",
  "대지여유(㎡)",
  "주차수용(대)",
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
  "후보좌표",
  "로드뷰기준",
  "카카오맵",
  "카카오로드뷰",
  "인접필지상세",
] as const;

/** CSV 셀 이스케이프 (쉼표·따옴표·개행) */
export function escapeCsvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * 인접 필지 상세 한 칸: `법정동 지번 · 지목 · 면적㎡ · 거리m · 지도/로드뷰 링크`를
 * ` ; `로 이어 붙인다(CSV 한 행 안에서 필지별로 지도 링크를 바로 열 수 있게).
 */
export function farmlandDetailCell(candidate: Candidate): string {
  return candidate.farmlands
    .map((parcel) => {
      const links = parcelMapLinks(parcel, { sigunguName: candidate.sigunguName });
      const parts = [
        `${parcel.legalDongName} ${parcel.jibun}`.trim(),
        parcel.jimok,
        `${parcel.areaM2}㎡`,
        `거리 ${parcel.distanceM}m`,
      ];
      if (links.mapUrl) parts.push(`지도 ${links.mapUrl}`);
      if (links.roadviewUrl) parts.push(`로드뷰 ${links.roadviewUrl}`);
      return parts.join(" ");
    })
    .join(" ; ");
}

export function candidateToRow(candidate: Candidate, index: number): string[] {
  const vehicle = vehicleProfileOf(candidate);
  const group = priorityGroupOf(candidate);
  const links = candidateMapLinks(candidate, { name: resolveDisplayName(candidate).name });
  const site = siteAnalysisOf(candidate);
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
    site.valid ? String(site.coveragePercent) : "",
    site.valid ? String(site.openAreaM2) : "",
    site.valid ? String(site.cars) : "",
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
    coordPointText(candidateCoordinate(candidate)) ?? "",
    links.roadviewBasis ?? "",
    links.mapUrl ?? "",
    links.roadviewUrl ?? "",
    farmlandDetailCell(candidate),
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

export function csvFileName(baseDate: string, suffix?: string | null): string {
  const tag = suffix ? `_${suffix}` : "";
  return `농지법_위반_후보_${baseDate.replace(/-/g, "")}${tag}.csv`;
}
