import type { Candidate, PoiSummary } from "./types";
import { cleanName } from "./display-name";

/**
 * 현장 확인 우선순위 (차량 유입 업종 + 수동 확인 후순위)
 *
 * 농지 무단 주차·야적은 **차가 동시에 많이 오는 업종**에서 먼저 생긴다.
 * 그래서 0~100 교차 분석 점수(지도 매칭·밀도·인접 필지)는 그대로 두고,
 * "차량이 몰릴 가능성이 큰 업종"과 "실영업 검증 여부"를 별도 축으로 두어 정렬한다.
 *
 * 정렬 순서
 *  ① 실영업 검증(verified) + 차량유입 높음 → 최상단
 *  ② 실영업 검증된 일반 업종
 *  ③ 수동 확인 필요(지도 미확인 · 상호 없음) → 후순위
 *
 * 같은 단계 안에서는 `점수 + 차량유입 가중`(정렬 지수) → 점수 → 인접 필지 수 → 최근 수집 순으로 비교한다.
 * 순수 함수만 두어 서버(API 정렬)와 화면(배지·이유 표시)이 같은 판정을 쓴다.
 */

export type VehicleTier = "high" | "medium" | "low" | "unknown";

/** 정렬 지수에 더하는 차량 유입 가중치 (0~100 점수 위에 얹는 값) */
export const VEHICLE_WEIGHT: Record<VehicleTier, number> = {
  high: 20,
  medium: 8,
  low: 0,
  unknown: 0,
};

/** 화면·CSV에 쓰는 짧은 라벨 */
export const VEHICLE_TIER_LABEL: Record<VehicleTier, string> = {
  high: "🚗 차량유입 높음",
  medium: "차량유입 보통",
  low: "차량유입 낮음",
  unknown: "업종 미판정",
};

/** CSV·리포트에 쓰는 값 (이모지 없이) */
export const VEHICLE_TIER_TEXT: Record<VehicleTier, string> = {
  high: "높음",
  medium: "보통",
  low: "낮음",
  unknown: "미판정",
};

export interface VehicleInput {
  /** 카카오 POI 업종 경로 (예: "음식점 > 카페 > 커피전문점 > 천씨씨커피") */
  category?: string | null;
  /** 카카오 카테고리 그룹 코드 (예: CE7) — 저장된 문서에는 없을 수 있다 */
  categoryGroupCode?: string | null;
  /** 대표 상호 */
  name?: string | null;
  /** 건축물대장 세부용도 (예: 휴게음식점) */
  detailUseName?: string | null;
  /** 건축물대장 주용도 (예: 제1종근린생활시설) */
  mainUseName?: string | null;
}

export interface VehicleProfile {
  tier: VehicleTier;
  /** 화면 배지 문구 */
  label: string;
  /** 판정 근거 업종 묶음 (예: "카페·베이커리") */
  sector: string | null;
  /** 정렬 지수에 더하는 가중치 */
  weight: number;
  /** 판정에 실제로 쓰인 근거 (업종 경로 또는 상호·용도) */
  evidence: string | null;
}

interface SectorRule {
  tier: "high" | "medium" | "low";
  sector: string;
  keywords: readonly string[];
}

/**
 * 업종 키워드 규칙 — 위에서부터 먼저 맞는 규칙을 쓴다.
 * (예: "창고형매장"은 high, "창고"는 low → high 규칙이 먼저다)
 */
const SECTOR_RULES: readonly SectorRule[] = [
  // ── 차량이 몰리는 업종 (최상단) ─────────────────────────
  {
    tier: "high",
    sector: "카페·베이커리",
    keywords: ["카페", "커피", "베이커리", "제과", "빵집", "디저트", "도넛", "브런치", "베이글"],
  },
  {
    tier: "high",
    sector: "음식점·식당",
    keywords: [
      "음식점",
      "식당",
      "한식",
      "중식",
      "일식",
      "양식",
      "분식",
      "치킨",
      "통닭",
      "피자",
      "국밥",
      "해장국",
      "칼국수",
      "국수",
      "양꼬치",
      "곱창",
      "족발",
      "보쌈",
      "고기",
      "육류",
      "횟집",
      "활어",
      "뷔페",
      "패스트푸드",
      "주점",
      "호프",
      "술집",
      "백반",
      "김밥",
      "떡볶이",
      "돈까스",
      "반점",
      "식육",
    ],
  },
  {
    tier: "high",
    sector: "마트·대형매장",
    keywords: ["대형마트", "마트", "하나로", "백화점", "아울렛", "쇼핑몰", "창고형", "대형소매점", "농협유통"],
  },
  {
    tier: "high",
    sector: "캠핑·관광·레저",
    keywords: [
      "캠핑",
      "야영",
      "관광",
      "레저",
      "펜션",
      "체험마을",
      "수영장",
      "낚시",
      "골프",
      "승마",
      "스키",
      "놀이공원",
      "휴양림",
      "계곡",
    ],
  },
  {
    tier: "high",
    sector: "세차·정비·주유",
    keywords: ["세차", "정비", "카센터", "자동차", "주유", "충전소", "타이어", "렌터카", "중고차", "오토"],
  },
  {
    tier: "high",
    sector: "화원·자재·건재",
    keywords: [
      "화원",
      "조경",
      "자재",
      "건재",
      "철물",
      "목재",
      "골재",
      "시멘트",
      "농자재",
      "종묘",
      "건설기계",
      "중장비",
      "레미콘",
    ],
  },
  {
    tier: "high",
    sector: "물류·운송",
    keywords: ["물류", "운송", "화물", "택배", "집하", "유통", "배송", "퀵서비스"],
  },
  {
    tier: "high",
    sector: "주차장",
    keywords: ["주차장", "공영주차"],
  },

  // ── 차량 방문이 어느 정도 있는 업종 ─────────────────────
  {
    tier: "medium",
    sector: "학원·교육",
    keywords: ["학원", "교습소", "독서실", "학습지", "어린이집", "유치원"],
  },
  {
    tier: "medium",
    sector: "여가·유흥",
    keywords: ["피시방", "pc방", "게임방", "노래방", "당구장", "볼링", "만화카페"],
  },
  {
    tier: "medium",
    sector: "체육·목욕",
    keywords: ["헬스", "체육", "사우나", "목욕", "찜질", "수련원"],
  },
  {
    tier: "medium",
    sector: "뷰티·생활서비스",
    keywords: ["미용실", "이용원", "미용", "네일", "세탁", "수선"],
  },
  {
    tier: "medium",
    sector: "소매·편의",
    keywords: ["편의점", "슈퍼", "소매점", "약국", "정육점", "청과", "반찬", "농협"],
  },
  {
    tier: "medium",
    sector: "의료",
    keywords: ["동물병원", "병원", "의원", "한의원", "보건소", "요양"],
  },
  {
    tier: "medium",
    sector: "종교·공공·숙박",
    keywords: [
      "교회",
      "성당",
      "사찰",
      "대웅전",
      "법당",
      "암자",
      "기도원",
      "행정기관",
      "공공기관",
      "관공서",
      "주민센터",
      "읍사무소",
      "면사무소",
      "우체국",
      "소방",
      "파출소",
      "복지관",
      "쉼터",
      "여관",
      "모텔",
      "호텔",
      "민박",
      "은행",
    ],
  },
  {
    tier: "medium",
    sector: "식품·제조",
    keywords: ["양조", "주류제조", "제분", "도정", "식품제조"],
  },
  {
    tier: "medium",
    sector: "상가·프라자",
    keywords: ["프라자", "상가", "계량", "정미소", "검정"],
  },

  // ── 차량 유입이 적은 업종 (사무·창고·개인 점포) ─────────
  {
    tier: "low",
    sector: "사무·창고·공장",
    keywords: [
      "사무실",
      "사무소",
      "오피스",
      "창고",
      "공장",
      "제조",
      "작업장",
      "공업",
      "부동산",
      "공인중개",
      "전문대행",
      "축사",
      "비닐하우스",
      "온실",
      "전기실",
      "기계실",
    ],
  },
  {
    tier: "low",
    sector: "주거·마을시설",
    keywords: ["주택", "아파트", "빌라", "마을회관", "경로당", "위원회", "단체", "협회", "자택"],
  },
];

/**
 * 카카오 카테고리 그룹 코드 → 차량 유입 단계.
 * 새로 수집되는 후보는 그룹 코드가 함께 저장되어 업종 문구가 바뀌어도 판정이 흔들리지 않는다.
 */
const GROUP_CODE_RULES: Record<string, { tier: VehicleTier; sector: string }> = {
  CE7: { tier: "high", sector: "카페·베이커리" },
  FD6: { tier: "high", sector: "음식점·식당" },
  MT1: { tier: "high", sector: "마트·대형매장" },
  AT4: { tier: "high", sector: "캠핑·관광·레저" },
  PK6: { tier: "high", sector: "주차장" },
  OL7: { tier: "high", sector: "세차·정비·주유" },
  CS2: { tier: "medium", sector: "소매·편의" },
  CT1: { tier: "medium", sector: "여가·유흥" },
  AD5: { tier: "medium", sector: "종교·공공·숙박" },
  HP8: { tier: "medium", sector: "의료" },
  PM9: { tier: "medium", sector: "소매·편의" },
  AC5: { tier: "medium", sector: "학원·교육" },
  PO3: { tier: "medium", sector: "종교·공공·숙박" },
  SC4: { tier: "medium", sector: "학원·교육" },
  PS3: { tier: "medium", sector: "학원·교육" },
  BK9: { tier: "medium", sector: "종교·공공·숙박" },
  AG2: { tier: "low", sector: "사무·창고·공장" },
};

function profileOf(tier: VehicleTier, sector: string | null, evidence: string | null): VehicleProfile {
  return { tier, sector, weight: VEHICLE_WEIGHT[tier], label: VEHICLE_TIER_LABEL[tier], evidence };
}

/** 업종·상호·용도 문구로 차량 유입 단계를 판정한다. */
export function classifyVehicleIntake(input: VehicleInput): VehicleProfile {
  const code = (input.categoryGroupCode ?? "").trim().toUpperCase();
  const fromCode = code ? GROUP_CODE_RULES[code] : undefined;
  if (fromCode) {
    return profileOf(fromCode.tier, fromCode.sector, `카카오 그룹 ${code}`);
  }

  const category = (input.category ?? "").trim();
  const name = cleanName(input.name);
  const detailUse = (input.detailUseName ?? "").trim();
  const mainUse = (input.mainUseName ?? "").trim();
  const source = [category, name, detailUse, mainUse].filter((value): value is string => Boolean(value));
  if (source.length === 0) return profileOf("unknown", null, null);

  const text = source.join(" ").toLowerCase();
  for (const rule of SECTOR_RULES) {
    const hit = rule.keywords.find((keyword) => text.includes(keyword.toLowerCase()));
    if (hit) {
      // 근거는 업종 경로를 우선, 없으면 상호·용도를 보여 준다.
      const evidence = category || name || detailUse || mainUse || null;
      return profileOf(rule.tier, rule.sector, evidence ? `${hit} · ${evidence}` : hit);
    }
  }

  return profileOf("unknown", null, category || name || detailUse || null);
}

type CandidateIdentity = Pick<Candidate, "buildingName" | "detailUseName" | "mainUseName" | "poi"> & {
  address?: string | null;
};

/** 후보 문서에서 차량 유입 판정을 계산한다. */
export function vehicleProfileOf(candidate: CandidateIdentity): VehicleProfile {
  const poi = candidate.poi as Pick<PoiSummary, "primaryName" | "primaryCategory"> & {
    primaryCategoryGroupCode?: string | null;
  };
  return classifyVehicleIntake({
    category: poi?.primaryCategory ?? null,
    categoryGroupCode: poi?.primaryCategoryGroupCode ?? null,
    name: cleanName(candidate.buildingName) ?? poi?.primaryName ?? null,
    detailUseName: candidate.detailUseName,
    mainUseName: candidate.mainUseName,
  });
}

/** 지도에서 실영업 장소로 확인된 후보인가 */
export function isPoiVerified(candidate: Pick<Candidate, "poi">): boolean {
  return candidate.poi?.status === "verified" && (candidate.poi?.matchedCount ?? 0) > 0;
}

/** 정렬 단계: 0 = 검증+차량유입 높음, 1 = 검증 일반, 2 = 수동 확인(후순위) */
export type PriorityGroup = 0 | 1 | 2;

export const PRIORITY_GROUP_LABEL: Record<PriorityGroup, string> = {
  0: "① 검증 + 차량유입 높음",
  1: "② 검증 일반 업종",
  2: "③ 수동 확인",
};

export const PRIORITY_GROUP_ORDER_NOTE =
  "정렬: ① 실영업 검증 + 차량유입 높은 업종 → ② 검증된 일반 업종 → ③ 수동 확인(지도 미확인·상호 없음)";

export function priorityGroupOf(candidate: Pick<Candidate, "poi">): PriorityGroup {
  if (!isPoiVerified(candidate)) return 2;
  return vehicleProfileOf(candidate as CandidateIdentity).tier === "high" ? 0 : 1;
}

/**
 * 정렬 지수 = 0~100 점수 + 차량유입 가중(높음 20 · 보통 8 · 낮음/미판정 0).
 * 수동 확인 후보는 실영업이 확인되지 않았으므로 가중을 얹지 않는다.
 */
export function priorityIndexOf(candidate: Pick<Candidate, "poi" | "score"> & Partial<CandidateIdentity>): number {
  const base = candidate.score?.score ?? 0;
  if (!isPoiVerified(candidate)) return base;
  return base + vehicleProfileOf(candidate as CandidateIdentity).weight;
}

/** 같은 단계 안의 비교: 정렬 지수 → 점수 → 인접 필지 수 → 최근 수집 */
export function compareCandidatePriority(a: Candidate, b: Candidate): number {
  const groupDiff = priorityGroupOf(a) - priorityGroupOf(b);
  if (groupDiff !== 0) return groupDiff;

  const indexDiff = priorityIndexOf(b) - priorityIndexOf(a);
  if (indexDiff !== 0) return indexDiff;

  const scoreDiff = (b.score?.score ?? 0) - (a.score?.score ?? 0);
  if (scoreDiff !== 0) return scoreDiff;

  const farmlandDiff = (b.farmlandStats?.total ?? 0) - (a.farmlandStats?.total ?? 0);
  if (farmlandDiff !== 0) return farmlandDiff;

  if (a.lastSeenAt !== b.lastSeenAt) return a.lastSeenAt < b.lastSeenAt ? 1 : -1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function sortCandidatesByPriority<T extends Candidate>(candidates: T[]): T[] {
  return [...candidates].sort(compareCandidatePriority);
}

/** 화면·CSV·리포트에 보여 줄 정렬 이유 한 줄 */
export function priorityReasonOf(candidate: Candidate): string {
  const group = priorityGroupOf(candidate);
  const profile = vehicleProfileOf(candidate);
  const parts: string[] = [PRIORITY_GROUP_LABEL[group]];

  if (group === 2) {
    const hasName = Boolean(cleanName(candidate.buildingName) || cleanName(candidate.poi?.primaryName));
    parts.push(hasName ? "지도 미확인" : "상호 없음·지도 미확인");
    parts.push("가중 없음");
  } else {
    parts.push(profile.sector ? `${profile.label} (${profile.sector})` : profile.label);
    parts.push(`가중 +${profile.weight}`);
  }

  return `${parts.join(" · ")}`;
}
