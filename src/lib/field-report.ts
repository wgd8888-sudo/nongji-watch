import type { Candidate, FarmlandParcel } from "./types";
import { DATA_STATUS_LABEL, GRADE_LABEL, M2_PER_PYEONG } from "./constants";
import {
  adjacentProfileOf,
  adjacentProfileText,
  adjacentRiskFactsOf,
  adjacentRiskText,
  type AdjacentProfile,
} from "./adjacent-risk";
import { resolveDisplayName } from "./display-name";
import { candidateMapLinks, parcelMapLinks, type MapLinks } from "./map-links";
import { floorTextOf, formatDateTime, formatNumber } from "./format";
import { PARKING_AREA_PER_CAR_M2, siteAnalysisOf } from "./site-analysis";
import {
  REGION_CONTACT_DISCLAIMER,
  regionContactLine,
  regionContactNote,
  regionContactOf,
  type RegionContact,
} from "./region-contacts";
import {
  PRIORITY_GROUP_LABEL,
  VEHICLE_TIER_TEXT,
  priorityGroupOf,
  vehicleProfileOf,
} from "./priority";

/**
 * 현장 확인 체크리스트 · 지자체 민원(신고) 초안 생성기
 *
 * 후보 1건을 골라 “무엇을 눈으로 확인하고 무엇을 물어볼지”를 한 장으로 만든다.
 * - 순수 함수만 두어 화면(드로어 미리보기·복사·다운로드)과 테스트가 같은 문구를 쓴다.
 * - 후보 자체 좌표(Candidate.lat·lng)가 있으면 그 지점으로 지도·로드뷰를 열고, 없으면 주소 기반 카카오맵 검색 + 인접 필지 좌표 로드뷰를 쓴다.
 * - 법적 단정 없이 “확인 요청 · 의심 정황” 톤을 유지한다. 위반 여부는 현장 확인과
 *   관할 행정청의 사실관계 확인으로만 정해진다.
 */

/** 주차 1대당 필요한 면적(주차면 + 통로) — 대지 여유면적으로 수용 대수를 가늠하는 기준 */
export { PARKING_AREA_PER_CAR_M2 } from "./site-analysis";

/** 현장 체크리스트 항목 수 (17항목 고정 — 요약 문구·저장 기록의 분모) */
export const FIELD_CHECK_ITEMS_COUNT = 17;

/** 민원 제출 창구 — 국민신문고 (무료, 회원가입 없이 본인확인 후 접수) */
export const EPEOPLE_URL = "https://www.epeople.go.kr";

/**
 * 지목·지적도 교차 확인 — 토지이음(한국국토정보공사 운영, 공식·무료).
 * 주소(지번)로 검색해 토지이용계획·지목·경계를 본다(2026-12-14 접속 확인).
 * 필지 바로 열기 링크가 없어 검색 진입 주소만 넣고, 주소는 민원 본문에 함께 적는다.
 */
export const LAND_CATEGORY_CHECK_URL = "https://www.eum.go.kr/web/am/amMain.jsp";

/** 체크리스트 묶음 (출력 순서 고정) */
export type FieldCheckGroup = "성토·포장" | "주차·야적" | "출입로·시설" | "차량" | "기록";

export const FIELD_CHECK_GROUP_ORDER: readonly FieldCheckGroup[] = [
  "성토·포장",
  "주차·야적",
  "출입로·시설",
  "차량",
  "기록",
];

export interface FieldCheckItem {
  key: string;
  group: FieldCheckGroup;
  label: string;
  /** 후보 데이터로 미리 채운 확인 기준값 (없으면 현장 눈으로만 판단) */
  hint: string | null;
  /** 인접 농지 정황상 이 후보에서 특히 먼저 볼 항목인가 */
  emphasis?: boolean;
}

export interface ParkingEstimate {
  /** 대지면적 − 건축면적 = 주차·야적으로 쓸 수 있는 여유면적 ㎡ */
  openAreaM2: number;
  /** 여유면적으로 수용 가능한 주차 대수 (30㎡/대 기준, 내림) */
  cars: number;
  /** 화면·리포트에 쓰는 산출 근거 한 줄 */
  basis: string;
}

/**
 * 대지 여유면적(대지 − 건축면적)으로 대지 안 주차 수용 대수를 추정한다.
 *
 * 이 숫자를 넘는 차량이 보이면 대지 밖(인접 농지) 주차를 의심해 볼 수 있다.
 * 그래서 점수·판정이 아니라 “현장에서 비교할 기준값”으로만 쓴다.
 */
export function parkingEstimateOf(
  candidate: Pick<Candidate, "platAreaM2" | "buildingAreaM2">,
): ParkingEstimate | null {
  const site = siteAnalysisOf(candidate);
  if (!site.valid) return null;
  return {
    openAreaM2: site.openAreaM2,
    cars: site.cars,
    basis: `대지 ${formatNumber(site.platAreaM2, 1)}㎡ − 건축면적 ${formatNumber(
      site.footprintM2,
      1,
    )}㎡ = 여유 ${formatNumber(site.openAreaM2, 1)}㎡ → 약 ${site.cars}대 (${PARKING_AREA_PER_CAR_M2}㎡/대 기준)`,
  };
}

/** 인접 농지 현황 한 줄 (체크리스트·초안 공통) */
export function farmlandSummaryOf(
  candidate: Pick<Candidate, "farmlands" | "farmlandStats" | "landSource"> & {
    landStatus?: Candidate["landStatus"];
  },
): string {
  const farmlands = Array.isArray(candidate.farmlands) ? candidate.farmlands : [];
  const stats = candidate.farmlandStats;

  if (farmlands.length > 0 && stats) {
    const parts = [
      `인접 농지 ${stats.total}필지 · 합계 ${formatNumber(stats.areaM2, 1)}㎡ (${formatNumber(
        stats.areaM2 / M2_PER_PYEONG,
        1,
      )}평)`,
      `전 ${stats.jeon} · 답 ${stats.dap} · 과 ${stats.gwa}`,
    ];
    if (stats.nearestM !== null && Number.isFinite(stats.nearestM)) {
      parts.push(`최근접 ${stats.nearestM}m`);
    }
    if (candidate.landSource === "farmmap") {
      parts.push("팜맵 항공영상 판독(2020~2022) — 지적공부상 지목이 아님");
    } else if (candidate.landSource === "vworld") {
      parts.push("연속지적도 기준");
    }
    return parts.join(" · ");
  }

  if (candidate.landStatus === "pending") {
    return "인접 농지 수집 대기 — 현장에서 지적도(토지이음)로 경계를 먼저 확인";
  }
  if (candidate.landStatus && candidate.landStatus !== "verified") {
    return `인접 농지 미조회(${DATA_STATUS_LABEL[candidate.landStatus]}) — 현장에서 지적도(토지이음)로 경계 확인`;
  }
  return "설정 반경 내 인접 전·답·과 필지 없음";
}

/** 차량이 몰리는 시간대에 방문하면 동시 주차를 확인하기 쉽다 */
export function visitTipOf(
  candidate: Pick<Candidate, "poi" | "buildingName" | "detailUseName" | "mainUseName">,
): string {
  const profile = vehicleProfileOf(candidate);
  if (profile.tier === "high") {
    return `차량 유입이 많은 업종(${profile.sector ?? profile.label})입니다. 점심시간(11:30~13:30)이나 주말 오후에 방문하면 동시 주차·야적을 확인하기 쉽습니다.`;
  }
  if (profile.tier === "unknown") {
    return "업종이 판정되지 않았습니다. 영업 중인 시간대(평일 낮 또는 주말 오후)에 방문해 실제 운영과 주차 상황을 함께 확인하세요.";
  }
  return "영업 개시 후 2~3시간 뒤나 주말 오후에 방문하면 차량·야적 상황을 보기 쉽습니다.";
}

/**
 * `대규모(1,000㎡↑)` 정황만 있는 후보에서도 최소한 먼저 볼 핵심 3항목.
 * 경계·근접·전 정황이 전혀 없어도 큰 필지 옆이면 “경계를 넘는 포장·성토”와
 * “주차 위치 구분”, “인접 농지 전경 촬영”은 그대로 핵심이기 때문이다.
 */
export const ADJACENT_MIN_EMPHASIS_KEYS: readonly string[] = [
  "boundary-expand",
  "parking-location",
  "photo-parcel",
];

/**
 * 인접 농지 정황에 따라 “먼저 볼” 체크리스트 항목을 고른다.
 *
 * - 경계에 맞닿거나 10m 안에 붙은 필지가 있으면 경계를 넘는 포장·출입로·구조물·주차 위치가 핵심이다.
 * - 전(밭)이 있으면 성토·포장 흔적을 그 방향에서 먼저 본다.
 * - 그 둘이 없고 1,000㎡ 넘는 큰 필지만 있으면("대규모" 단독) 최소 핵심 3항목을 강조한다.
 *   큰 필지 하나가 통째로 전용되면 넘어오는 면적이 커서, 정황 블록만 있고 체크리스트에
 *   아무 표시가 없던 앞선 동작(2026-12-14)과 달리 목록에서도 볼 순서가 드러난다.
 * - 정황이 없거나(전·근접·대규모 모두 해당 없음) 인접 자료가 없으면 강조하지 않는다.
 * - 17항목 전체를 강조하면 의미가 없어지므로, 현장에서 순서를 앞당길 3~7개만 고른다.
 */
export function adjacentEmphasisKeys(profile: AdjacentProfile): string[] {
  if (profile.total === 0) return [];
  const keys: string[] = [];
  const push = (...items: string[]) => {
    for (const item of items) if (!keys.includes(item)) keys.push(item);
  };
  if (profile.touching || profile.near) {
    push("boundary-expand", "access-road", "parking-location", "structures", "photo-parcel");
  }
  if (profile.jeon > 0) {
    push("fill-traces", "paving");
  }
  if (keys.length === 0 && profile.largeCount > 0) {
    push(...ADJACENT_MIN_EMPHASIS_KEYS);
  }
  return keys;
}

/** 현장 리포트·드로어에 쓰는 인접 정황 요약 (정황이 없으면 null) */
export interface FieldRiskSummary {
  /** 배지용 짧은 정황 — `경계 맞닿음 · 전 4곳 · 대규모 4곳` */
  text: string;
  /** 필지 수·지목·거리·최대 면적까지 붙인 상세 */
  detail: string;
  /** 민원 초안·체크리스트에 넣는 구체 수치 줄 */
  facts: string[];
  /** 중점 확인 항목 키 */
  emphasisKeys: string[];
}

/** 후보 1건의 인접 위험 정황 요약 (눈에 띄는 정황이 없으면 null) */
export function adjacentRiskOf(
  candidate: Pick<Candidate, "farmlands">,
): FieldRiskSummary | null {
  const profile = adjacentProfileOf(candidate);
  const text = adjacentRiskText(profile);
  if (!text) return null;
  return {
    text,
    detail: adjacentProfileText(profile),
    facts: adjacentRiskFactsOf(profile),
    emphasisKeys: adjacentEmphasisKeys(profile),
  };
}

/** 현장에서 눈으로 확인할 항목 목록 (후보 데이터로 기준값을 미리 채운다) */
export function fieldChecklist(candidate: Candidate): FieldCheckItem[] {
  const farmSummary = farmlandSummaryOf(candidate);
  const parking = parkingEstimateOf(candidate);
  const emphasis = new Set(adjacentEmphasisKeys(adjacentProfileOf(candidate)));
  const nearest = candidate.farmlandStats?.nearestM;
  const nearestText =
    nearest !== null && nearest !== undefined && Number.isFinite(nearest) ? `최근접 인접 필지 ${nearest}m` : null;

  const items: FieldCheckItem[] = [
    {
      key: "fill-traces",
      group: "성토·포장",
      label: "인접 농지에 성토(흙·골재 반입) 흔적이 있는가",
      hint: farmSummary,
    },
    {
      key: "paving",
      group: "성토·포장",
      label: "아스콘·콘크리트·쇄석으로 새로 포장된 구간이 있는가",
      hint: "포장 경계가 지적도(토지이음)상 필지 경계와 일치하는지 대조",
    },
    {
      key: "boundary-expand",
      group: "성토·포장",
      label: "포장·성토 구간이 후보지 경계를 넘어 인접 필지까지 이어지는가",
      hint: nearestText,
    },
    {
      key: "parking",
      group: "주차·야적",
      label: "인접 농지에 승용·화물 차량이 주차되어 있는가",
      hint: farmSummary,
    },
    {
      key: "stockpile",
      group: "주차·야적",
      label: "자재·폐기물·농기계 등 야적물이 쌓여 있는가",
      hint: "야적물 종류와 대략적인 점유 면적을 함께 기록",
    },
    {
      key: "parking-facility",
      group: "주차·야적",
      label: "주차 유도선·차단기·주차 안내판이 농지 쪽에 설치되었는가",
      hint: "후보 대지가 아닌 인접 필지 위에 설치된 시설물인지 확인",
    },
    {
      key: "access-road",
      group: "출입로·시설",
      label: "후보 건물에서 인접 농지로 이어지는 출입로가 새로 난 곳이 있는가",
      hint: "포장이 끊기지 않고 이어지는 지점을 중심으로 확인",
    },
    {
      key: "structures",
      group: "출입로·시설",
      label: "펜스·담장·컨테이너·창고 등 구조물이 농지 위에 있는가",
      hint: "구조물 위치가 후보 대지 안인지 인접 필지인지 구분해 기록",
    },
    {
      key: "drainage",
      group: "출입로·시설",
      label: "배수로·측구가 매립되거나 위치가 바뀌었는가",
      hint: "성토·포장 구간과 맞닿은 배수로를 따라 확인",
    },
    {
      key: "parking-count",
      group: "차량",
      label: "동시 주차 대수를 세어 기입 (요일·시각 포함)",
      hint: parking?.basis ?? null,
    },
    {
      key: "parking-location",
      group: "차량",
      label: "차량이 후보 대지 안인지 인접 농지 안인지 구분해 기입",
      hint: parking
        ? `대지 안 수용 추정 ${parking.cars}대 — 이보다 많으면 인접 농지 주차를 의심`
        : "대지 경계와 주차 위치를 지적도에 표시해 두기",
    },
    {
      key: "photo-front",
      group: "기록",
      label: "후보 건물 정면(간판 포함) 촬영",
      hint: "상호·업종이 사진에서 확인되도록 촬영",
    },
    {
      key: "photo-parcel",
      group: "기록",
      label: "인접 농지 방향 주차·야적 전경 촬영",
      hint: "하늘·지평선이 함께 나오게 넓게 촬영",
    },
    {
      key: "photo-traces",
      group: "기록",
      label: "성토·포장 흔적 근접 촬영",
      hint: "포장 경계와 흙이 드러난 단면을 함께",
    },
    {
      key: "photo-facility",
      group: "기록",
      label: "출입로·펜스 등 시설물 촬영",
      hint: "시설물과 건물이 한 장에 들어오게",
    },
    {
      key: "photo-location",
      group: "기록",
      label: "촬영 위치(GPS)·시각이 사진에 남았는지 확인",
      hint: "휴대폰 위치 정보 저장이 켜져 있는지 확인",
    },
    {
      key: "photo-compare",
      group: "기록",
      label: "지적도(토지이음) 화면과 현장 경계를 나란히 대조",
      hint: "필지 번호가 보이도록 지적도 화면도 함께 촬영",
    },
  ];

  return emphasis.size > 0
    ? items.map((item) => (emphasis.has(item.key) ? { ...item, emphasis: true } : item))
    : items;
}

/** 체크리스트를 묶음별로 나눈다(빈 묶음 제외, 출력 순서 고정) */
export function groupFieldChecklist(
  items: FieldCheckItem[],
): Array<{ group: FieldCheckGroup; items: FieldCheckItem[] }> {
  return FIELD_CHECK_GROUP_ORDER.map((group) => ({
    group,
    items: items.filter((item) => item.group === group),
  })).filter((entry) => entry.items.length > 0);
}

/** 관할 행정청 이름 (시군구명 → ○○군청·○○시청·○○구청) */
export function agencyNameOf(sigunguName: string | null | undefined): string {
  const name = (sigunguName ?? "").trim();
  if (!name) return "관할 시군구청 농지 담당 부서";
  if (name.endsWith("청")) return `${name} 농지 담당 부서`;
  return `${name}청 농지 담당 부서`;
}

export interface ComplaintParcelLine {
  jibun: string;
  jimok: FarmlandParcel["jimok"];
  areaM2: number;
  distanceM: number;
  mapUrl: string | null;
  roadviewUrl: string | null;
}

export interface ComplaintDraft {
  /** 민원 제목 (지번 + 상호, 중립적 표현) */
  title: string;
  /** 수신처 (담당 부서·전화 포함 한 줄) */
  agency: string;
  /** 수신처 상세 (부서명·대표전화·안내) */
  contact: RegionContact;
  /** 요지 3~4줄 */
  bullets: string[];
  /** 국민신문고·지자체 민원에 그대로 붙여 넣는 본문 (일반 텍스트) */
  body: string;
  /** 인접 필지별 참고 링크 */
  parcels: ComplaintParcelLine[];
  links: MapLinks;
  /** 현장 기록을 초안에 반영했을 때의 요약 (기록이 없으면 null) */
  fieldObservation: FieldObservationSummary | null;
}

export interface FieldReportOptions {
  /** 생성 시각 ISO (없으면 현재 시각) */
  generatedAt?: string;
  /** 현장 확인 담당자 이름 (초안에는 기재하지 않고 체크리스트 머리말에만 표시) */
  investigator?: string | null;
  /**
   * 현장 방문 기록(방문일·동시 주차 대수·체크 항목·현장 메모·사진 장수).
   * 넘기면 민원 초안 본문에 “현장 확인 사항” 절이 들어가고, 없으면 예전 초안 그대로다.
   */
  note?: FieldNoteInput | null;
}

/**
 * 민원 초안에 반영할 현장 기록의 최소 형태 (`FieldNote`와 호환).
 * 순환 import를 피하려고 구조적 타입으로 둔다 — field-notes 가 field-report 를 가져간다.
 */
export interface FieldNoteInput {
  checkedKeys?: string[] | null;
  visitDate?: string | null;
  parkingCount?: string | null;
  memo?: string | null;
  photos?: unknown[] | null;
}

/**
 * 체크리스트 key → 민원 본문에 쓸 객관적 현장 관찰 문구.
 * 체크리스트 항목(질문형)을 그대로 옮기지 않고, 확인된 정황을 사실 톤의 짧은 명사구로 정리한다.
 */
export const FIELD_OBSERVATION_LABELS: Readonly<Record<string, string>> = {
  "fill-traces": "성토(흙·골재 반입) 흔적",
  paving: "아스콘·콘크리트·쇄석 새 포장 구간",
  "boundary-expand": "인접 필지까지 이어지는 포장·성토 구간",
  parking: "인접 농지에 주차된 차량",
  stockpile: "자재·폐기물·농기계 등 야적물",
  "parking-facility": "농지 쪽 주차 유도선·차단기·안내판",
  "access-road": "인접 농지로 이어지는 새 출입로",
  structures: "농지 위 펜스·담장·컨테이너·창고 등 구조물",
  drainage: "매립되었거나 위치가 바뀐 배수로·측구",
  "parking-count": "동시 주차 대수 현장 확인",
  "parking-location": "주차 위치(후보 대지 안/인접 농지 안) 구분",
  "photo-front": "후보 건물 정면(간판) 촬영",
  "photo-parcel": "인접 농지 방향 주차·야적 전경 촬영",
  "photo-traces": "성토·포장 흔적 근접 촬영",
  "photo-facility": "출입로·펜스 등 시설물 촬영",
  "photo-location": "촬영 위치·시각 기록 확인",
  "photo-compare": "지적도와 현장 경계 대조",
};

/**
 * 현장 메모를 민원 본문에 넣기 전에 정리한다.
 * - 줄바꿈·제어문자·과도한 공백을 정리한다.
 * - 주민등록번호·전화번호·이메일처럼 개인정보로 보이는 값은 마스킹한다.
 * - 너무 길면 600자에서 줄인다(초안 본문이 지나치게 길어지지 않게).
 */
export function sanitizeFieldMemoForComplaint(memo: string | null | undefined): string | null {
  if (typeof memo !== "string") return null;
  const cleaned = memo
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!cleaned) return null;
  const redacted = cleaned
    .replace(/\b\d{6}\s?[-–]\s?\d{7}\b/g, "[주민등록번호 생략]")
    .replace(/\b0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, "[연락처 생략]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[이메일 생략]");
  return redacted.length > 600 ? `${redacted.slice(0, 600).trimEnd()}…` : redacted;
}

/** 동시 주차 대수 표기 — 숫자만 있으면 `6대`, 범위 표기(`5~6`)는 그대로 둔다. */
export function fieldParkingCountText(count: string | null | undefined): string | null {
  if (typeof count !== "string" && typeof count !== "number") return null;
  const text = String(count).replace(/\s+/g, " ").trim();
  if (!text) return null;
  return /^\d+$/.test(text) ? `${text}대` : text;
}

/** 민원 초안에 반영할 현장 확인 사항 요약 */
export interface FieldObservationSummary {
  /** 반영할 현장 기록이 하나라도 있는가 */
  hasAny: boolean;
  visitDate: string | null;
  parkingCount: string | null;
  /** 표기용 동시 주차 (`6대`) */
  parkingText: string | null;
  /** 체크리스트 순서대로 정리한 관찰 문구 */
  checkedLabels: string[];
  /** 정제·마스킹한 현장 메모 */
  memo: string | null;
  photoCount: number;
  /** 요지(bullets)용 한 줄 요약 */
  summaryText: string | null;
}

/**
 * 현장 기록에서 민원 초안에 넣을 확인 사항을 뽑는다.
 * - 체크 항목은 체크리스트 순서대로 정리한다(누른 순서가 아니라 화면 순서).
 * - 방문일은 `YYYY-MM-DD` 형식만 받는다(잘못된 값은 넣지 않음).
 */
export function fieldObservationOf(
  note: FieldNoteInput | null | undefined,
  checklist: Pick<FieldCheckItem, "key" | "label">[] = [],
): FieldObservationSummary {
  const empty: FieldObservationSummary = {
    hasAny: false,
    visitDate: null,
    parkingCount: null,
    parkingText: null,
    checkedLabels: [],
    memo: null,
    photoCount: 0,
    summaryText: null,
  };
  if (!note) return empty;

  const rawDate = typeof note.visitDate === "string" ? note.visitDate.trim() : "";
  const visitDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
  const rawParking =
    typeof note.parkingCount === "string" || typeof note.parkingCount === "number"
      ? String(note.parkingCount).trim()
      : "";
  const parkingCount = rawParking || null;
  const parkingText = fieldParkingCountText(parkingCount);

  const checkedSet = new Set(
    (Array.isArray(note.checkedKeys) ? note.checkedKeys : [])
      .filter((key): key is string => typeof key === "string")
      .map((key) => key.trim())
      .filter(Boolean),
  );
  const checkedLabels: string[] = [];
  if (checklist.length > 0) {
    for (const item of checklist) {
      if (!checkedSet.has(item.key)) continue;
      const label = FIELD_OBSERVATION_LABELS[item.key] ?? item.label.trim().replace(/[?？]+$/, "");
      if (label && !checkedLabels.includes(label)) checkedLabels.push(label);
    }
  } else {
    for (const key of checkedSet) {
      const label = FIELD_OBSERVATION_LABELS[key] ?? key;
      if (!checkedLabels.includes(label)) checkedLabels.push(label);
    }
  }

  const memo = sanitizeFieldMemoForComplaint(note.memo ?? null);
  const photoCount = Array.isArray(note.photos) ? note.photos.length : 0;
  const hasAny = Boolean(visitDate || parkingText || checkedLabels.length > 0 || memo || photoCount > 0);
  if (!hasAny) return empty;

  const parts: string[] = [];
  if (visitDate) parts.push(`방문 ${visitDate}`);
  if (parkingText) parts.push(`동시 주차 ${parkingText}`);
  if (checkedLabels.length > 0) parts.push(`확인 항목 ${checkedLabels.length}개`);
  if (memo) parts.push("메모 있음");
  if (photoCount > 0) parts.push(`사진 ${photoCount}장`);

  return {
    hasAny: true,
    visitDate,
    parkingCount,
    parkingText,
    checkedLabels,
    memo,
    photoCount,
    summaryText: parts.join(" · "),
  };
}

/** 민원 본문 3항(현장 확인 사항)에 들어갈 줄 — 반영할 기록이 없으면 빈 배열 */
function fieldConfirmationLinesOf(observation: FieldObservationSummary): string[] {
  if (!observation.hasAny) return [];
  const lines: string[] = [];
  lines.push(
    `3. 현장 확인 사항${observation.visitDate ? ` (${observation.visitDate} 방문)` : ""}`,
  );
  if (observation.visitDate) lines.push(`- 방문일: ${observation.visitDate}`);
  if (observation.parkingText) lines.push(`- 현장 확인 동시 주차: ${observation.parkingText}`);
  if (observation.checkedLabels.length > 0) {
    lines.push(`- 현장에서 확인된 정황: ${observation.checkedLabels.join(", ")}`);
  }
  if (observation.memo) {
    const memoLines = observation.memo.split("\n").filter((line) => line.trim());
    if (memoLines.length === 1) {
      lines.push(`- 현장 메모: ${memoLines[0]}`);
    } else if (memoLines.length > 1) {
      lines.push("- 현장 메모:");
      for (const line of memoLines) lines.push(`  - ${line}`);
    }
  }
  if (observation.photoCount > 0) {
    lines.push(`- 현장 사진: ${observation.photoCount}장 촬영(제출 시 별도 첨부)`);
  }
  lines.push("- 위 내용은 현장 방문 시 눈으로 확인한 사항이며, 실제 위반 여부는 담당 부서의 확인이 필요합니다.");
  return lines;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** 인접 필지의 법정동 표기 — 같은 법정동코드면 후보의 리 단위 이름을 쓴다(팜맵이 읍면 단위로 줄 수 있음) */
function parcelDongNameOf(
  candidate: Pick<Candidate, "legalDongCode" | "legalDongName">,
  parcel: Pick<FarmlandParcel, "legalDongCode" | "legalDongName">,
): string {
  const own = (candidate.legalDongName ?? "").trim();
  const other = (parcel.legalDongName ?? "").trim();
  if (own && parcel.legalDongCode && parcel.legalDongCode === candidate.legalDongCode) return own;
  return other || own;
}

/** 후보 1건의 지자체 확인 요청(민원) 초안 — 법적 단정 없이 확인 요청 톤 */
export function buildComplaintDraft(candidate: Candidate, options: FieldReportOptions = {}): ComplaintDraft {
  const display = resolveDisplayName(candidate);
  const contact = regionContactOf(candidate.sigunguName);
  const agency = regionContactLine(contact);
  const contactNote = regionContactNote(contact);
  const links = candidateMapLinks(candidate, { name: display.name });
  const vehicle = vehicleProfileOf(candidate);
  const address =
    candidate.address?.trim() ||
    [candidate.sigunguName, candidate.legalDongName, candidate.jibun].filter(Boolean).join(" ");
  const parcelLines: ComplaintParcelLine[] = (candidate.farmlands ?? []).map((parcel) => {
    const parcelLinks = parcelMapLinks(parcel, { sigunguName: candidate.sigunguName });
    return {
      jibun: `${parcelDongNameOf(candidate, parcel)} ${parcel.jibun}`.trim(),
      jimok: parcel.jimok,
      areaM2: round1(Number(parcel.areaM2) || 0),
      distanceM: round1(Number(parcel.distanceM) || 0),
      mapUrl: parcelLinks.mapUrl,
      roadviewUrl: parcelLinks.roadviewUrl,
    };
  });

  const title = `${candidate.sigunguName} ${candidate.legalDongName} ${candidate.jibun}${
    display.hasName ? ` (${display.name})` : ""
  } 인접 농지 이용 실태 확인 요청`;

  const stats = candidate.farmlandStats;
  const profile = adjacentProfileOf(candidate);
  const riskText = adjacentRiskText(profile);
  const riskFacts = adjacentRiskFactsOf(profile);
  const farmLine =
    parcelLines.length > 0
      ? `${stats.total}필지 ${formatNumber(stats.areaM2, 1)}㎡ (전 ${stats.jeon} · 답 ${stats.dap} · 과 ${stats.gwa}${
          stats.nearestM !== null && Number.isFinite(stats.nearestM) ? ` · 최근접 ${stats.nearestM}m` : ""
        })`
      : farmlandSummaryOf(candidate);

  // 현장 방문 기록이 있으면 민원 본문 3항(현장 확인 사항)과 요지에 반영한다.
  const observation = fieldObservationOf(options.note, fieldChecklist(candidate));
  const fieldLines = fieldConfirmationLinesOf(observation);
  const hasFieldConfirmation = fieldLines.length > 0;
  const requestSectionNo = hasFieldConfirmation ? 4 : 3;
  const referenceSectionNo = hasFieldConfirmation ? 5 : 4;

  const bullets = [
    `대상: ${address} — ${candidate.mainUseName}${
      candidate.detailUseName ? ` / ${candidate.detailUseName}` : ""
    } · 인허가 ${candidate.permitType} ${candidate.permitDate}`,
    `인접 농지: ${farmLine}`,
    ...(riskText
      ? [`인접 정황: ${riskText}${riskFacts.length > 0 ? ` — ${riskFacts.join(" · ")}` : ""}`]
      : []),
    "확인 요청: 인접 농지의 성토·포장 등 형질 변경, 차량 주차·야적, 농지전용 허가·지목 변경 이력",
    "요청 사유: 공개 데이터(건축인허가 · 인접 농지 · 지도 실영업) 교차 분석에서 현장 확인이 필요한 정황이 확인됨",
  ];
  if (observation.hasAny && observation.summaryText) {
    bullets.push(`현장 확인: ${observation.summaryText}`);
  }

  const lines: string[] = [];
  lines.push("안녕하십니까.");
  lines.push("");
  lines.push(
    "아래 토지와 인접한 시설의 이용 실태에 대해 확인을 요청드립니다. 공개 데이터를 교차 확인한 결과, 인접 농지의 이용 현황을 현장에서 확인할 필요가 있는 정황이 있어 연락드립니다.",
  );
  lines.push("");
  lines.push("1. 대상 시설");
  lines.push(`- 주소: ${address}`);
  lines.push(`- 상호: ${display.name}${display.source === "poi" ? " (지도에서 확인된 상호)" : ""}`);
  lines.push(
    `- 용도: ${candidate.mainUseName}${candidate.detailUseName ? ` / ${candidate.detailUseName}` : ""}`,
  );
  lines.push(
    `- 인허가: ${candidate.permitType} ${candidate.permitDate} · 대지 ${formatNumber(
      candidate.platAreaM2,
      1,
    )}㎡ · 연면적 ${formatNumber(candidate.totalFloorAreaM2, 1)}㎡${
      floorTextOf(candidate.floorCount) ? ` · ${floorTextOf(candidate.floorCount)}` : ""
    }`,
  );
  if (candidate.pnu) lines.push(`- PNU: ${candidate.pnu}`);
  lines.push("");

  lines.push("2. 인접 농지 현황 (후보 필지 경계 기준 반경 내)");
  if (parcelLines.length > 0) {
    for (const parcel of parcelLines) {
      lines.push(
        `- ${candidate.sigunguName} ${parcel.jibun} (${parcel.jimok}, ${formatNumber(
          parcel.areaM2,
          1,
        )}㎡, 경계에서 약 ${parcel.distanceM}m)`,
      );
    }
    lines.push(
      `- 합계 ${stats.total}필지 ${formatNumber(stats.areaM2, 1)}㎡${candidate.landSource === "farmmap" ? " (팜맵 항공영상 판독값 — 지적공부상 지목이 아닐 수 있음)" : ""}`,
    );
  } else {
    lines.push(`- ${farmLine}`);
    lines.push("- 인접 필지 정보는 조회되지 않아, 현장에서 지적도 기준으로 확인이 필요합니다.");
  }
  if (riskFacts.length > 0) {
    lines.push(`- 정황: ${riskFacts.join(" · ")}`);
    lines.push(
      `- 위 정황은 ${
        candidate.landSource === "farmmap" ? "팜맵 항공영상 판독값" : "연속지적도"
      }에 근거하므로, 지목·면적은 지적도에서 교차 확인이 필요합니다.`,
    );
  }
  lines.push("");

  if (hasFieldConfirmation) {
    lines.push(...fieldLines);
    lines.push("");
  }

  lines.push(`${requestSectionNo}. 확인 요청 사항`);
  lines.push("- 위 인접 농지에 성토, 아스콘·쇄석 포장 등 형질 변경이 있었는지");
  lines.push("- 위 농지에 차량 주차 또는 자재·폐기물 야적이 이루어지고 있는지, 그 위치가 농지 경계 안인지");
  lines.push("- 위 시설의 출입로·주차장·펜스 등이 농지전용 허가(또는 신고) 없이 조성되었는지");
  lines.push("- 위 농지의 지목·이용 현황이 지적공부와 일치하는지, 최근 지목 변경 이력이 있는지");
  lines.push("- 위반 사항이 확인될 경우 담당 부서의 조치 계획과 안내를 받을 수 있는지");
  lines.push("");

  lines.push(`${referenceSectionNo}. 참고 자료`);
  lines.push(`- 담당 부서: ${agency}${contact.department ? " — 농지 담당" : ""}`);
  if (contactNote) lines.push(`- 연락 안내: ${contactNote}`);
  lines.push(`- 국민신문고(민원 신청): ${EPEOPLE_URL} — 위 본문을 그대로 붙여 넣어 접수할 수 있습니다.`);
  lines.push(
    `- 지목·지적도 교차 확인(토지이음, 공식·무료): ${LAND_CATEGORY_CHECK_URL} — 주소(지번)로 검색`,
  );
  lines.push(`- 카카오맵: ${links.mapUrl ?? "-"}`);
  if (links.roadviewUrl) {
    lines.push(`- 로드뷰: ${links.roadviewUrl}${links.roadviewBasis ? ` (기준: ${links.roadviewBasis})` : ""}`);
  }
  for (const parcel of parcelLines) {
    if (parcel.mapUrl) lines.push(`- ${parcel.jibun} 지도: ${parcel.mapUrl}`);
  }
  lines.push(
    `- 교차 확인 자료: 건축인허가(건축물대장) · 인접 농지(${
      candidate.landSource === "farmmap" ? "팜맵 판독" : candidate.landSource === "vworld" ? "연속지적도" : "공개 지적 데이터"
    }) · 지도 실영업 확인${vehicle.sector ? ` (${vehicle.sector}, 차량 유입 ${VEHICLE_TIER_TEXT[vehicle.tier]})` : ""}`,
  );
  lines.push("");

  lines.push(
    "※ 위 내용은 공개 데이터를 교차 분석한 결과로, 위반 여부를 단정하지 않습니다. 현장 실태를 확인해 주시고, 확인 결과와 담당 부서의 안내를 받고자 합니다.",
  );
  lines.push("감사합니다.");

  return {
    title,
    agency,
    contact,
    bullets,
    body: lines.join("\n"),
    parcels: parcelLines,
    links,
    fieldObservation: observation.hasAny ? observation : null,
  };
}

/**
 * 현장 기록을 반영한 민원 초안을 바로 만드는 편의 함수.
 * `buildComplaintDraft(candidate, { note })`와 같은 결과를 돌려준다.
 * 기록이 없으면(null·undefined) 예전과 동일한 초안이 나온다.
 */
export function buildCivilComplaintDraft(
  candidate: Candidate,
  note?: FieldNoteInput | null,
): ComplaintDraft {
  return buildComplaintDraft(candidate, { note });
}

export interface FieldReport {
  generatedAt: string;
  /** 대표 상호 (없으면 `(상호 없음)`) */
  name: string;
  title: string;
  checklist: FieldCheckItem[];
  checklistGroups: Array<{ group: FieldCheckGroup; items: FieldCheckItem[] }>;
  /** 데이터에서 미리 확인한 참고 사항 */
  notes: string[];
  /** 인접 농지 위험 정황 (정황이 없으면 null) */
  risk: FieldRiskSummary | null;
  visitTip: string;
  draft: ComplaintDraft;
  /** 현장 기록을 초안에 반영했을 때의 요약 (기록이 없으면 null) */
  fieldObservation: FieldObservationSummary | null;
  links: MapLinks;
  fileName: string;
  markdown: string;
}

function cell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function seoulDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** 화면에서 체크한 항목을 Markdown 체크박스(`- [x]`)로 반영한다 (복사·다운로드용). */
export function markChecklistInMarkdown(
  markdown: string,
  items: FieldCheckItem[],
  checkedKeys: Iterable<string>,
): string {
  const keys = new Set(checkedKeys);
  let output = markdown;
  for (const item of items) {
    if (!keys.has(item.key)) continue;
    output = output.replace(`- [ ] ${item.label}`, `- [x] ${item.label}`);
  }
  return output;
}

/** 다운로드 파일명: 현장확인_시군구_법정동_지번_YYYYMMDD.md */
export function fieldReportFileName(
  candidate: Pick<Candidate, "sigunguName" | "legalDongName" | "jibun">,
  generatedAt: string = new Date().toISOString(),
): string {
  const safe = (value: string | null | undefined) =>
    (value ?? "")
      .trim()
      .replace(/[\\/:*?"<>|]/g, "-")
      .replace(/\s+/g, "");
  const parts = ["현장확인", safe(candidate.sigunguName), safe(candidate.legalDongName), safe(candidate.jibun)].filter(
    Boolean,
  );
  return `${parts.join("_")}_${seoulDate(generatedAt).replace(/-/g, "")}.md`;
}

/** 후보 1건의 현장 확인 리포트(체크리스트 + 민원 초안)를 만든다. */
export function buildFieldReport(candidate: Candidate, options: FieldReportOptions = {}): FieldReport {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const display = resolveDisplayName(candidate);
  const links = candidateMapLinks(candidate, { name: display.name });
  const vehicle = vehicleProfileOf(candidate);
  const group = priorityGroupOf(candidate);
  const parking = parkingEstimateOf(candidate);
  const site = siteAnalysisOf(candidate);
  const checklist = fieldChecklist(candidate);
  const checklistGroups = groupFieldChecklist(checklist);
  const draft = buildComplaintDraft(candidate, options);
  const visitTip = visitTipOf(candidate);
  const risk = adjacentRiskOf(candidate);

  const address =
    candidate.address?.trim() ||
    [candidate.sigunguName, candidate.legalDongName, candidate.jibun].filter(Boolean).join(" ");

  const notes: string[] = [];
  notes.push(farmlandSummaryOf(candidate));
  if (risk) notes.push(`인접 위험 정황: ${risk.text} — ${risk.detail}`);
  notes.push(
    `지도 실영업: ${DATA_STATUS_LABEL[candidate.poi.status]}${
      candidate.poi.primaryName ? ` — ${candidate.poi.primaryName}` : ""
    }${candidate.poi.primaryCategory ? ` (${candidate.poi.primaryCategory})` : ""}`,
  );
  notes.push(
    `차량 유입: ${vehicle.label}${vehicle.sector ? ` · ${vehicle.sector}` : ""}${
      vehicle.evidence ? ` (근거: ${vehicle.evidence})` : ""
    }`,
  );
  if (parking) {
    notes.push(`대지 안 주차 여유: ${parking.basis}`);
  }
  if (site.valid) {
    notes.push(
      `건폐율 ${site.coveragePercent}% · ${site.levelLabel} — ${site.parkingNote}`,
    );
  }
  if (links.roadviewUrl) {
    notes.push(
      links.roadviewSource === "candidate"
        ? `로드뷰는 후보 지점 좌표(${links.roadviewBasis ?? "저장 좌표"})를 기준으로 엽니다.`
        : "로드뷰는 후보 자체 좌표가 없어 경계에 맞닿은 가장 가까운 인접 필지 좌표를 기준으로 엽니다(후보 지점 좌표 미저장).",
    );
  }
  if (candidate.landStatus && candidate.landStatus !== "verified") {
    notes.push(`인접 농지 조회 상태: ${DATA_STATUS_LABEL[candidate.landStatus]} (가짜 필지 없음)`);
  }

  const title = `현장 확인 · 민원 초안 — ${candidate.sigunguName} ${candidate.legalDongName} ${candidate.jibun}${
    display.hasName ? ` (${display.name})` : ""
  }`;

  const lines: string[] = [];
  lines.push(`# ${title}`);
  lines.push("");
  lines.push(`- 생성 시각: ${formatDateTime(generatedAt)} (KST)`);
  if (options.investigator) lines.push(`- 현장 확인 담당: ${options.investigator}`);
  lines.push(
    `- 후보: ${address} · ${candidate.mainUseName}${
      candidate.detailUseName ? ` / ${candidate.detailUseName}` : ""
    }`,
  );
  lines.push(
    `- 점수: ${candidate.score.score}점 (${GRADE_LABEL[candidate.score.grade]}) · 정렬 단계: ${
      PRIORITY_GROUP_LABEL[group]
    }`,
  );
  lines.push(`- 차량 유입: ${vehicle.label}${vehicle.sector ? ` · ${vehicle.sector}` : ""}`);
  lines.push("");
  lines.push(
    "> 이 문서는 공개 데이터 교차 분석으로 만든 **현장 확인 보조 자료**입니다. 위반 여부를 확정하지 않으며, 확인 결과는 관할 행정청의 사실관계 확인으로 정리됩니다.",
  );
  lines.push("");
  lines.push("## 1. 대상 요약");
  lines.push("");
  lines.push("| 항목 | 값 |");
  lines.push("|---|---|");
  lines.push(`| 주소 | ${cell(address)} |`);
  lines.push(`| 상호 | ${cell(display.name)}${display.source === "poi" ? " (지도 확인)" : ""} |`);
  lines.push(`| 용도 | ${cell(candidate.mainUseName)}${candidate.detailUseName ? ` / ${cell(candidate.detailUseName)}` : ""} |`);
  lines.push(`| 인허가 | ${candidate.permitType} ${candidate.permitDate} |`);
  lines.push(`| 대지면적 | ${candidate.platAreaM2}㎡ (${candidate.platAreaPyeong}평) |`);
  lines.push(
    `| 건축면적 | ${candidate.buildingAreaM2}㎡${floorTextOf(candidate.floorCount) ? ` · ${floorTextOf(candidate.floorCount)}` : ""} |`,
  );
  lines.push(`| 연면적 | ${candidate.totalFloorAreaM2}㎡ |`);
  if (site.valid) {
    lines.push(
      `| 건폐율 | ${site.coveragePercent}% · 여유 ${formatNumber(site.openAreaM2, 1)}㎡ (약 ${site.cars}대) — ${site.levelLabel} |`,
    );
  }
  lines.push(`| PNU | ${cell(candidate.pnu ?? "확인 필요")} |`);
  lines.push(`| 인접 농지 | ${cell(farmlandSummaryOf(candidate))} |`);
  if (risk) lines.push(`| 인접 위험 정황 | ${cell(risk.text)} — ${cell(risk.detail)} |`);
  lines.push(`| 지도 | ${links.mapUrl ? `[카카오맵](${links.mapUrl})` : "-"}${links.roadviewUrl ? ` · [로드뷰](${links.roadviewUrl})` : ""} |`);
  if (links.roadviewBasis) lines.push(`| 로드뷰 기준 | ${cell(links.roadviewBasis)} |`);
  lines.push("");

  lines.push("**데이터에서 확인된 참고 사항**");
  lines.push("");
  for (const note of notes) lines.push(`- ${note}`);
  lines.push("");

  if (draft.parcels.length > 0) {
    lines.push("**인접 필지**");
    lines.push("");
    lines.push("| 법정동·지번 | 지목 | 면적(㎡) | 거리(m) | 지도 |");
    lines.push("|---|---|---:|---:|---|");
    for (const parcel of draft.parcels) {
      const parcelParts: string[] = [];
      if (parcel.mapUrl) parcelParts.push(`[지도](${parcel.mapUrl})`);
      if (parcel.roadviewUrl) parcelParts.push(`[로드뷰](${parcel.roadviewUrl})`);
      lines.push(
        `| ${cell(parcel.jibun)} | ${parcel.jimok} | ${formatNumber(parcel.areaM2, 1)} | ${parcel.distanceM} | ${
          parcelParts.join(" · ") || "-"
        } |`,
      );
    }
    lines.push("");
  }

  lines.push("## 2. 현장 확인 체크리스트");
  lines.push("");
  lines.push(`> ${visitTip}`);
  lines.push("");
  if (risk && risk.facts.length > 0) {
    lines.push(`**⚠️ 인접 위험 정황 — 중점 확인** (${risk.text})`);
    lines.push("");
    for (const fact of risk.facts) lines.push(`- ${fact}`);
    lines.push(
      `- 아래 체크리스트의 중점 ${risk.emphasisKeys.length}항목을 먼저 보고, 지목·경계는 [토지이음](${LAND_CATEGORY_CHECK_URL})에서 교차 확인하세요.`,
    );
    lines.push("");
  }
  for (const entry of checklistGroups) {
    lines.push(`### ${entry.group}`);
    lines.push("");
    for (const item of entry.items) {
      lines.push(`- [ ] ${item.label}${item.emphasis ? " ⚠️ 중점" : ""}`);
      if (item.hint) lines.push(`  - 기준: ${item.hint}`);
    }
    lines.push("");
  }

  lines.push("## 3. 지자체 확인 요청(민원) 초안");
  lines.push("");
  lines.push(`- 수신: ${draft.agency} · 또는 [국민신문고](${EPEOPLE_URL}) > 민원 신청`);
  const contactNote = regionContactNote(draft.contact);
  if (contactNote) lines.push(`- 연락 안내: ${contactNote}`);
  lines.push(`- 제목: ${draft.title}`);
  lines.push("");
  lines.push("**요지**");
  lines.push("");
  for (const bullet of draft.bullets) lines.push(`- ${bullet}`);
  lines.push("");
  lines.push("**본문 (그대로 붙여넣기)**");
  lines.push("");
  lines.push("```text");
  lines.push(draft.body);
  lines.push("```");
  lines.push("");

  lines.push("## 4. 유의사항");
  lines.push("");
  lines.push("- 위반 여부는 단정하지 않았습니다. 현장 확인과 관할 행정청의 사실관계 확인 결과에 따라 정리하세요.");
  lines.push("- 신고자 인적사항(이름·연락처)은 초안에 넣지 않았습니다. 제출 화면에서 직접 기입하세요.");
  lines.push("- 사진·영상은 촬영 일시와 위치가 남도록 원본 그대로 첨부하는 편이 좋습니다.");
  lines.push("- 제출은 관할 시군구청 민원실 또는 국민신문고(https://www.epeople.go.kr)에서 할 수 있습니다.");
  lines.push("- 포상금 요건·절차는 관할 지자체(또는 국민신문고) 안내를 확인하세요.");
  lines.push(`- ${REGION_CONTACT_DISCLAIMER}`);
  lines.push("- 인접 농지 정보는 공개 지적/항공영상 판독값이므로, 지목·면적은 제출 전 지적도로 다시 확인하세요.");
  lines.push("");

  return {
    generatedAt,
    name: display.name,
    title,
    checklist,
    checklistGroups,
    notes,
    risk,
    visitTip,
    draft,
    fieldObservation: draft.fieldObservation,
    links,
    fileName: fieldReportFileName(candidate, generatedAt),
    markdown: lines.join("\n"),
  };
}
