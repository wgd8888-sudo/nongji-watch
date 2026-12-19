import type { Candidate, DataMode, PipelineOptions } from "../types";
import { DATA_STATUS_LABEL, GRADE_LABEL } from "../constants";
import { formatDateTime, floorTextOf } from "../format";
import { resolveDisplayName } from "../display-name";
import { candidateMapLinks, parcelMapLinks, type MapLinks } from "../map-links";
import { candidateCoordinate, coordPointText, coordSourceText } from "../coords";
import { siteAnalysisOf } from "../site-analysis";
import {
  fieldRecordComplaintText,
  fieldRecordLine,
  fieldRecordShortText,
  fieldRecordSummaryText,
  hasFieldComplaint,
  type FieldRecordExport,
  type FieldRecordMap,
} from "../field-export";
import {
  PRIORITY_GROUP_LABEL,
  PRIORITY_GROUP_ORDER_NOTE,
  VEHICLE_TIER_LABEL,
  priorityGroupOf,
  vehicleProfileOf,
} from "../priority";

export interface MarkdownMeta {
  generatedAt?: string;
  options?: Pick<PipelineOptions, "baseDate" | "months" | "radiusM" | "minPlatAreaM2" | "maxPlatAreaM2">;
  range?: { from: string; to: string };
  dataMode?: DataMode;
  storeName?: string;
  /** 적용된 필터 문구 (예: "🚗 차량유입 높음만") — 현장에서 어떤 조건의 목록인지 확인용 */
  filters?: string[];
  /**
   * 브라우저에 저장된 현장 기록 요약 (후보 ID별).
   * 있으면 리포트에 방문일·동시 주차·체크·사진 장수·메모를 함께 적는다(사진 원본은 제외).
   */
  fieldRecords?: FieldRecordMap;
}

/** 현장 확인용 지도 링크 묶음 — Markdown 링크로 만든다 */
function mapLinkMd(links: MapLinks): string {
  const parts: string[] = [];
  if (links.mapUrl) parts.push(`[지도](${links.mapUrl})`);
  if (links.roadviewUrl) parts.push(`[로드뷰](${links.roadviewUrl})`);
  return parts.length > 0 ? parts.join(" · ") : "-";
}

function cell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function modeLabel(mode?: MarkdownMeta["dataMode"]): string {
  if (mode === "live") return "실데이터";
  if (mode === "mixed") return "일부 출처 미연동 (미조회 항목은 비움)";
  if (mode === "mock") return "목업(테스트 전용)";
  if (mode === "unconfigured") return "실데이터 미연동";
  return "-";
}

/** 현장 확인·신고 정리용 Markdown 리포트 */
export function buildMarkdownReport(candidates: Candidate[], meta: MarkdownMeta = {}): string {
  const generatedAt = meta.generatedAt ?? new Date().toISOString();
  const lines: string[] = [];

  lines.push("# 농지법 위반 포상 대상 후보 리포트");
  lines.push("");
  lines.push(`- 생성 시각: ${formatDateTime(generatedAt)} (KST)`);
  if (meta.range) lines.push(`- 조회 기간: ${meta.range.from} ~ ${meta.range.to}`);
  if (meta.options) {
    lines.push(
      `- 조건: 대지 ${Math.round(meta.options.minPlatAreaM2)}~${Math.round(meta.options.maxPlatAreaM2)}㎡ · 인접 반경 ${meta.options.radiusM}m`,
    );
  }
  lines.push(`- 데이터 모드: ${modeLabel(meta.dataMode)}`);
  lines.push(`- 후보 수: ${candidates.length}건`);
  // 현장 기록은 브라우저에만 있으므로, 넘겨받은 요약만 적는다(지금 목록에 있는 후보 기준).
  const fieldRecords = meta.fieldRecords ?? {};
  const recordOf = (candidate: Candidate): FieldRecordExport | null => fieldRecords[candidate.id] ?? null;
  const shownRecords = candidates.map(recordOf).filter((record): record is FieldRecordExport => Boolean(record));
  if (shownRecords.length > 0) {
    const complaintNote = shownRecords.some((record) => hasFieldComplaint(record)) ? "·민원 접수" : "";
    lines.push(
      `- ${fieldRecordSummaryText(shownRecords)} 포함 — 방문일·동시 주차·체크·사진 장수·메모${complaintNote}는 이 브라우저에 저장된 현장 기록입니다(사진 원본은 화면·인쇄/PDF에만 첨부).`,
    );
  }
  if (meta.filters && meta.filters.length > 0) {
    lines.push(`- 적용 필터: ${meta.filters.join(" · ")}`);
  }
  lines.push(`- ${PRIORITY_GROUP_ORDER_NOTE} (동일 단계는 점수·인접 필지 순)`);
  const landSources = new Set(candidates.map((candidate) => candidate.landSource).filter(Boolean));
  if (landSources.has("farmmap")) {
    lines.push("- 인접 농지 출처: 팜맵 판독 (2020~2022년 항공영상 기준 경작 판독 — 지적공부상 지목이 아님)");
  }
  const pending = candidates.filter((candidate) => candidate.landStatus === "pending").length;
  if (pending > 0) {
    lines.push(`- 인접 농지 수집 대기: ${pending}건 (아직 조회 전 — 인접 농지 0점 처리)`);
  }
  lines.push("");
  lines.push("> 본 리포트는 공개 데이터 교차 분석 결과로, 위반 여부를 확정하지 않습니다. 현장 확인과 관할 행정청 사실관계 확인이 필요합니다.");
  lines.push("");

  if (meta.dataMode === "mock") {
    lines.push("> ⚠️ 테스트 목업 실행 결과입니다. 실제 신고 자료로 사용하지 마세요.");
    lines.push("");
  } else if (meta.dataMode === "mixed" || meta.dataMode === "unconfigured") {
    lines.push(
      "> ⓘ 연동되지 않은 출처는 임의 값으로 채우지 않고 비워 두었습니다(인접 농지 미조회 시 0점 처리). 리포트의 다른 항목은 실데이터입니다.",
    );
    lines.push("");
  }

  lines.push("## 요약");
  lines.push("");
  lines.push(
    `| # | 등급 | 점수 | 시군구 | 지번 | 상호 | 대지(㎡) | 인접 농지 | 지도 검증 | 차량 유입 | 카카오맵 |${
      shownRecords.length > 0 ? " 현장 기록 |" : ""
    }`,
  );
  lines.push(
    `|---:|---|---:|---|---|---|---:|---|---|---|---|${shownRecords.length > 0 ? "---|" : ""}`,
  );
  candidates.forEach((candidate, index) => {
    const links = candidateMapLinks(candidate, { name: resolveDisplayName(candidate).name });
    lines.push(
      `| ${index + 1} | ${GRADE_LABEL[candidate.score.grade]} | ${candidate.score.score} | ${cell(
        candidate.sigunguName,
      )} | ${cell(candidate.jibun)} | ${cell(resolveDisplayName(candidate).name)} | ${candidate.platAreaM2} | ${
        candidate.landStatus && candidate.landStatus !== "verified"
          ? `${DATA_STATUS_LABEL[candidate.landStatus]}(0점)`
          : `${candidate.farmlandStats.total}필지 (전 ${candidate.farmlandStats.jeon}/답 ${candidate.farmlandStats.dap}/과 ${candidate.farmlandStats.gwa})`
      } | ${
        DATA_STATUS_LABEL[candidate.poi.status]
      } | ${cell(VEHICLE_TIER_LABEL[vehicleProfileOf(candidate).tier])} | ${mapLinkMd(links)} |${
        shownRecords.length > 0 ? ` ${cell(fieldRecordShortText(recordOf(candidate)))} |` : ""
      }`,
    );
  });
  lines.push("");

  lines.push("## 후보 상세");
  lines.push("");
  candidates.forEach((candidate, index) => {
    const display = resolveDisplayName(candidate);
    const links = candidateMapLinks(candidate, { name: display.name });
    lines.push(`### ${index + 1}. ${display.name} — ${candidate.score.score}점 (${GRADE_LABEL[candidate.score.grade]})`);
    lines.push("");
    if (display.source === "poi") {
      lines.push(`- 상호: ${display.name} (지도 POI 확인 · 인허가 상호 없음)`);
    } else if (display.poiName && display.poiName !== display.name) {
      lines.push(`- 상호: ${display.name} (인허가) / 지도 장소명: ${display.poiName}`);
    }
    lines.push(`- 주소: ${candidate.address || `${candidate.sigunguName} ${candidate.legalDongName} ${candidate.jibun}`}`);
    lines.push(`- 카카오맵: ${mapLinkMd(links)}${links.roadviewBasis ? ` (로드뷰 기준: ${links.roadviewBasis})` : ""}`);
    lines.push(`- PNU: ${candidate.pnu ?? "확인 필요"}`);
    const coordinate = candidateCoordinate(candidate);
    lines.push(
      `- 좌표: ${
        coordinate
          ? `${coordPointText(coordinate)} · ${coordSourceText(coordinate.coordSource, coordinate.coordPrecision)}`
          : "저장된 좌표 없음 (지도는 주소 검색, 로드뷰는 최근접 인접 필지 좌표)"
      }`,
    );
    lines.push(`- 용도: ${candidate.mainUseName}${candidate.detailUseName ? ` / ${candidate.detailUseName}` : ""}`);
    lines.push(`- 인허가: ${candidate.permitType} ${candidate.permitDate}`);
    const floors = floorTextOf(candidate.floorCount);
    lines.push(
      `- 대지 ${candidate.platAreaM2}㎡ (${candidate.platAreaPyeong}평) / 연면적 ${candidate.totalFloorAreaM2}㎡${
        floors ? ` / ${floors}` : ""
      }`,
    );
    const site = siteAnalysisOf(candidate);
    if (site.valid) {
      lines.push(
        `- 건폐율 ${site.coveragePercent}% · 대지 여유 ${site.openAreaM2}㎡ (약 ${site.cars}대, ${site.levelLabel ?? "-"})`,
      );
    }
    lines.push(
      `- 지도 검증: ${DATA_STATUS_LABEL[candidate.poi.status]}${
        candidate.poi.primaryName ? ` — ${candidate.poi.primaryName}` : ""
      }`,
    );
    const vehicle = vehicleProfileOf(candidate);
    lines.push(
      `- 차량 유입: ${VEHICLE_TIER_LABEL[vehicle.tier]}${vehicle.sector ? ` · ${vehicle.sector}` : ""}${
        priorityGroupOf(candidate) === 2 ? "" : ` (정렬 가중 +${vehicle.weight})`
      }`,
    );
    lines.push(`- 정렬 단계: ${PRIORITY_GROUP_LABEL[priorityGroupOf(candidate)]}`);
    const record = recordOf(candidate);
    if (record) {
      lines.push(`- 현장 기록: ${cell(fieldRecordLine(record))}`);
      const complaintText = fieldRecordComplaintText(record);
      if (complaintText) lines.push(`- 민원 접수: ${cell(complaintText)}`);
      if (record.memo) {
        lines.push("- 현장 메모:");
        for (const memoLine of record.memo.split("\n")) {
          lines.push(`  - ${cell(memoLine.trim()) || "(빈 줄)"}`);
        }
      }
    }
    if (candidate.landStatus && candidate.landStatus !== "verified") {
      lines.push(`- 인접 농지 조회: ${DATA_STATUS_LABEL[candidate.landStatus]} (가짜 필지 없음)`);
    }
    lines.push("");
    lines.push("**점수 산출 근거**");
    lines.push("");
    lines.push("| 항목 | 점수 | 상세 |");
    lines.push("|---|---:|---|");
    for (const factor of candidate.score.factors) {
      lines.push(`| ${factor.label} | ${factor.points}/${factor.maxPoints} | ${cell(factor.detail)} |`);
    }
    lines.push("");

    if (candidate.farmlands.length > 0) {
      lines.push(`**인접 농지 (1:N · ${candidate.farmlandStats.total}필지 · 합계 ${candidate.farmlandStats.areaM2}㎡)**`);
      lines.push("");
      lines.push("| PNU | 법정동 | 지번 | 지목 | 면적(㎡) | 거리(m) | 카카오맵 |");
      lines.push("|---|---|---|---|---:|---:|---|");
      for (const parcel of candidate.farmlands) {
        const parcelLinks = parcelMapLinks(parcel, { sigunguName: candidate.sigunguName });
        const parcelParts: string[] = [];
        if (parcelLinks.mapUrl) parcelParts.push(`[지도](${parcelLinks.mapUrl})`);
        if (parcelLinks.roadviewUrl) parcelParts.push(`[로드뷰](${parcelLinks.roadviewUrl})`);
        lines.push(
          `| ${parcel.pnu} | ${cell(parcel.legalDongName)} | ${cell(parcel.jibun)} | ${parcel.jimok} | ${parcel.areaM2} | ${
            parcel.distanceM
          } | ${parcelParts.join(" · ") || "-"} |`,
        );
      }
      lines.push("");
      if (candidate.farmlandStats.nearestM !== null) {
        lines.push(`- 최근접 인접 필지까지 ${candidate.farmlandStats.nearestM}m (전 ${candidate.farmlandStats.jeon} · 답 ${candidate.farmlandStats.dap} · 과 ${candidate.farmlandStats.gwa})`);
        lines.push("");
      }
    }

    if (candidate.poi.providers.length > 0) {
      lines.push("**지도 제공자별 결과**");
      lines.push("");
      lines.push("| 제공자 | 상태 | 장소명 | 거리(m) | 메시지 |");
      lines.push("|---|---|---|---:|---|");
      for (const provider of candidate.poi.providers) {
        lines.push(
          `| ${provider.provider} | ${DATA_STATUS_LABEL[provider.status]} | ${cell(provider.matchedName ?? "-")} | ${
            provider.distanceM ?? "-"
          } | ${cell(provider.message ?? "")} |`,
        );
      }
      lines.push("");
    }
  });

  lines.push("## 유의사항");
  lines.push("");
  lines.push("- 건축인허가·건축물대장은 신고된 용도 기준이며, 실제 토지 이용과 다를 수 있습니다.");
  lines.push("- 지도 POI 매칭은 상호·주소 유사도 기반이므로 동일 상호의 다른 지점과 혼동될 수 있습니다.");
  lines.push("- 인접 농지 거리는 필지 중심점 기준 근사값이며, 실제 경계 접함 여부는 지적도 확인이 필요합니다.");
  lines.push("- 신고 전 관할 시군구청 농지 담당 부서에서 지목·이용 현황을 확인하세요.");
  lines.push("");

  return lines.join("\n");
}

export function markdownFileName(baseDate: string, suffix?: string | null): string {
  const tag = suffix ? `_${suffix}` : "";
  return `농지법_위반_후보_${baseDate.replace(/-/g, "")}${tag}.md`;
}
