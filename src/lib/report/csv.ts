import type { Candidate } from "../types";
import { GRADE_LABEL, DATA_STATUS_LABEL, LAND_SOURCE_LABEL } from "../constants";
import { resolveDisplayName } from "../display-name";
import { candidateMapLinks, parcelMapLinks } from "../map-links";
import { candidateCoordinate, coordPointText } from "../coords";
import { VEHICLE_TIER_TEXT, priorityGroupOf, priorityReasonOf, vehicleProfileOf } from "../priority";
import { siteAnalysisOf } from "../site-analysis";
import {
  FIELD_COMPLAINT_COLUMNS,
  FIELD_RECORD_COLUMNS,
  fieldRecordCells,
  fieldRecordComplaintCells,
  hasFieldComplaint,
  type FieldRecordExport,
  type FieldRecordMap,
} from "../field-export";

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

/**
 * 후보 1건을 CSV 한 행으로 만든다.
 * - `record`를 넘기지 않으면 현장 기록 열 없이(기존 형식)
 * - `null`을 넘기면 현장 기록 열은 있지만 이 후보 기록은 빈 칸
 * - 기록을 넘기면 방문일·동시 주차·체크·사진·메모·저장 시각을 덧붙인다
 */
export function candidateToRow(
  candidate: Candidate,
  index: number,
  record?: FieldRecordExport | null,
  includeComplaintColumns = false,
): string[] {
  const vehicle = vehicleProfileOf(candidate);
  const group = priorityGroupOf(candidate);
  const links = candidateMapLinks(candidate, { name: resolveDisplayName(candidate).name });
  const site = siteAnalysisOf(candidate);
  const row = [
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
  if (record === undefined) return row;
  const cells = fieldRecordCells(record);
  if (includeComplaintColumns) cells.push(...fieldRecordComplaintCells(record));
  return [...row, ...cells];
}

/** 지금 목록에 현장 기록이 하나라도 있으면 열을 덧붙인다(없으면 기존 형식 그대로). */
export function csvIncludesFieldRecords(
  candidates: readonly Candidate[],
  records?: FieldRecordMap | null,
): boolean {
  if (!records) return false;
  return candidates.some((candidate) => Boolean(records[candidate.id]));
}

/** 지금 목록에 민원 기록이 하나라도 있으면 민원 3열을 더 덧붙인다(기록이 없으면 기존 47열 그대로). */
export function csvIncludesComplaints(
  candidates: readonly Candidate[],
  records?: FieldRecordMap | null,
): boolean {
  if (!records) return false;
  return candidates.some((candidate) => hasFieldComplaint(records[candidate.id]));
}

export function csvColumnsFor(includeFieldRecords: boolean, includeComplaints = false): readonly string[] {
  if (!includeFieldRecords) return CSV_COLUMNS;
  return includeComplaints
    ? [...CSV_COLUMNS, ...FIELD_RECORD_COLUMNS, ...FIELD_COMPLAINT_COLUMNS]
    : [...CSV_COLUMNS, ...FIELD_RECORD_COLUMNS];
}

export function buildCsv(
  candidates: Candidate[],
  options: { bom?: boolean; records?: FieldRecordMap | null } = {},
): string {
  const { bom = true } = options;
  // 브라우저 현장 기록이 있으면 뒤에 6칸을 덧붙인다(기존 열 순서·개수는 그대로).
  const includeRecords = csvIncludesFieldRecords(candidates, options.records);
  const includeComplaints = includeRecords && csvIncludesComplaints(candidates, options.records);
  const lines = [csvColumnsFor(includeRecords, includeComplaints).join(",")];
  candidates.forEach((candidate, index) => {
    const record = includeRecords ? (options.records?.[candidate.id] ?? null) : undefined;
    lines.push(candidateToRow(candidate, index, record, includeComplaints).map(escapeCsvCell).join(","));
  });
  const body = lines.join("\r\n");
  return bom ? `\uFEFF${body}` : body;
}

export function csvFileName(baseDate: string, suffix?: string | null): string {
  const tag = suffix ? `_${suffix}` : "";
  return `농지법_위반_후보_${baseDate.replace(/-/g, "")}${tag}.csv`;
}
