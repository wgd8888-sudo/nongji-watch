/**
 * 목업 건축인허가 데이터
 *
 * ⚠️ 실존 건축물/업소 정보가 아니다. 외부 API 키가 없을 때 UI·파이프라인 검증용으로만 쓴다.
 * 모든 레코드는 sourceStatus: "mock" 으로 표시되고 화면에도 목업 배지가 붙는다.
 */
import type { BuildingRecord } from "../types";
import { addMonths, formatISODate, parseISODate } from "../date-range";
import { buildPnu } from "../pnu";

interface Seed {
  regionCode: string;
  regionName: string;
  dongCode: string;
  dongName: string;
  bonbeon: number;
  bubeon: number;
  name: string;
  use: string;
  detailUse: string;
  platArea: number;
  totalArea: number;
  buildingArea: number;
  floors: number;
  /** 기준일로부터 몇 개월 전 허가 */
  monthsAgo: number;
  daysAgo: number;
  latOffset: number;
  lngOffset: number;
  permitType: "허가" | "신고";
}

const SEEDS: Seed[] = [
  { regionCode: "43750", regionName: "진천군", dongCode: "25000", dongName: "성석리", bonbeon: 412, bubeon: 3, name: "성석 카페 온달", use: "제2종근린생활시설", detailUse: "휴게음식점", platArea: 168.4, totalArea: 214.6, buildingArea: 92.1, floors: 2, monthsAgo: 2, daysAgo: 11, latOffset: 0.012, lngOffset: -0.018, permitType: "허가" },
  { regionCode: "43750", regionName: "진천군", dongCode: "25300", dongName: "두촌리", bonbeon: 88, bubeon: 0, name: "두촌 편의점 하나로", use: "제1종근린생활시설", detailUse: "소매점", platArea: 132.2, totalArea: 118.4, buildingArea: 104.9, floors: 1, monthsAgo: 5, daysAgo: 2, latOffset: 0.031, lngOffset: 0.026, permitType: "신고" },
  { regionCode: "43750", regionName: "진천군", dongCode: "32000", dongName: "용정리", bonbeon: 231, bubeon: 7, name: "용정 공인중개사", use: "제1종근린생활시설", detailUse: "사무소", platArea: 104.6, totalArea: 96.8, buildingArea: 88.2, floors: 1, monthsAgo: 8, daysAgo: 19, latOffset: -0.014, lngOffset: 0.022, permitType: "신고" },
  { regionCode: "43750", regionName: "진천군", dongCode: "34000", dongName: "석사리", bonbeon: 57, bubeon: 12, name: "석사 미용실", use: "제2종근린생활시설", detailUse: "이용원", platArea: 121.9, totalArea: 208.7, buildingArea: 74.3, floors: 2, monthsAgo: 11, daysAgo: 4, latOffset: 0.026, lngOffset: -0.031, permitType: "허가" },
  { regionCode: "43750", regionName: "진천군", dongCode: "35000", dongName: "송림리", bonbeon: 194, bubeon: 0, name: "송림 세탁소", use: "제2종근린생활시설", detailUse: "세탁소", platArea: 148.3, totalArea: 96.2, buildingArea: 84.6, floors: 1, monthsAgo: 14, daysAgo: 23, latOffset: -0.022, lngOffset: -0.011, permitType: "신고" },
  { regionCode: "43750", regionName: "진천군", dongCode: "37000", dongName: "회죽리", bonbeon: 76, bubeon: 5, name: "회죽 분식", use: "제1종근린생활시설", detailUse: "일반음식점", platArea: 118.7, totalArea: 165.3, buildingArea: 78.9, floors: 2, monthsAgo: 17, daysAgo: 6, latOffset: 0.018, lngOffset: 0.034, permitType: "허가" },
  { regionCode: "43750", regionName: "진천군", dongCode: "25000", dongName: "성석리", bonbeon: 908, bubeon: 1, name: "성석 물류창고", use: "창고시설", detailUse: "창고", platArea: 452.0, totalArea: 380.0, buildingArea: 350.0, floors: 1, monthsAgo: 4, daysAgo: 15, latOffset: 0.041, lngOffset: 0.012, permitType: "허가" },
  { regionCode: "43750", regionName: "진천군", dongCode: "25000", dongName: "성석리", bonbeon: 1120, bubeon: 0, name: "성석 대형마트", use: "제2종근린생활시설", detailUse: "대형소매점", platArea: 1240.0, totalArea: 1580.0, buildingArea: 1100.0, floors: 2, monthsAgo: 6, daysAgo: 8, latOffset: -0.038, lngOffset: 0.019, permitType: "허가" },
  { regionCode: "43770", regionName: "음성군", dongCode: "25000", dongName: "읍내리", bonbeon: 143, bubeon: 2, name: "읍내 베이커리", use: "제2종근린생활시설", detailUse: "휴게음식점", platArea: 158.1, totalArea: 236.4, buildingArea: 88.7, floors: 2, monthsAgo: 3, daysAgo: 7, latOffset: 0.008, lngOffset: -0.014, permitType: "허가" },
  { regionCode: "43770", regionName: "음성군", dongCode: "25300", dongName: "무극리", bonbeon: 67, bubeon: 9, name: "무극 PC방", use: "제2종근린생활시설", detailUse: "인터넷컴퓨터게임시설", platArea: 176.5, totalArea: 312.8, buildingArea: 96.4, floors: 3, monthsAgo: 7, daysAgo: 21, latOffset: -0.019, lngOffset: 0.028, permitType: "허가" },
  { regionCode: "43770", regionName: "음성군", dongCode: "31000", dongName: "오류리", bonbeon: 205, bubeon: 4, name: "오류 정육점", use: "제1종근린생활시설", detailUse: "소매점", platArea: 110.9, totalArea: 102.3, buildingArea: 91.5, floors: 1, monthsAgo: 10, daysAgo: 13, latOffset: 0.024, lngOffset: -0.023, permitType: "신고" },
  { regionCode: "43770", regionName: "음성군", dongCode: "36000", dongName: "덕정리", bonbeon: 34, bubeon: 0, name: "덕정 세탁", use: "제2종근린생활시설", detailUse: "세탁소", platArea: 127.4, totalArea: 88.6, buildingArea: 80.2, floors: 1, monthsAgo: 13, daysAgo: 26, latOffset: -0.027, lngOffset: -0.017, permitType: "신고" },
  { regionCode: "43770", regionName: "음성군", dongCode: "37000", dongName: "신양리", bonbeon: 312, bubeon: 6, name: "신양 식당", use: "제1종근린생활시설", detailUse: "일반음식점", platArea: 142.8, totalArea: 119.7, buildingArea: 98.4, floors: 1, monthsAgo: 16, daysAgo: 3, latOffset: 0.016, lngOffset: 0.031, permitType: "신고" },
  { regionCode: "43770", regionName: "음성군", dongCode: "32000", dongName: "보천리", bonbeon: 91, bubeon: 8, name: "보천 슈퍼", use: "제1종근린생활시설", detailUse: "소매점", platArea: 99.6, totalArea: 84.2, buildingArea: 76.8, floors: 1, monthsAgo: 19, daysAgo: 9, latOffset: -0.034, lngOffset: 0.014, permitType: "신고" },
  { regionCode: "43770", regionName: "음성군", dongCode: "25000", dongName: "읍내리", bonbeon: 640, bubeon: 0, name: "읍내 사무소", use: "제1종근린생활시설", detailUse: "사무소", platArea: 62.3, totalArea: 58.1, buildingArea: 52.4, floors: 1, monthsAgo: 9, daysAgo: 17, latOffset: 0.036, lngOffset: 0.022, permitType: "신고" },
  { regionCode: "43770", regionName: "음성군", dongCode: "35000", dongName: "쌍정리", bonbeon: 128, bubeon: 3, name: "쌍정 카페", use: "제2종근린생활시설", detailUse: "휴게음식점", platArea: 210.5, totalArea: 355.9, buildingArea: 108.6, floors: 2, monthsAgo: 21, daysAgo: 5, latOffset: 0.021, lngOffset: -0.029, permitType: "허가" },
];

const REGION_CENTER: Record<string, { lat: number; lng: number }> = {
  "43750": { lat: 36.8554, lng: 127.4357 },
  "43770": { lat: 36.9403, lng: 127.6905 },
};

export function buildMockPermits(baseDate: string): BuildingRecord[] {
  const base = parseISODate(baseDate);
  return SEEDS.map((seed, index) => {
    const legalDongCode = `${seed.regionCode}${seed.dongCode}`;
    const pnu = buildPnu({
      legalDongCode,
      mountain: false,
      bonbeon: seed.bonbeon,
      bubeon: seed.bubeon,
    });
    const permitDate = formatISODate(addMonths(base, -seed.monthsAgo));
    const center = REGION_CENTER[seed.regionCode] ?? { lat: 36.9, lng: 127.55 };
    const jibun = seed.bubeon > 0 ? `${seed.bonbeon}-${seed.bubeon}` : `${seed.bonbeon}`;

    return {
      sourceId: `MOCK-${seed.regionCode}-${String(index + 1).padStart(4, "0")}`,
      pnu,
      legalDongCode,
      sigunguCode: seed.regionCode,
      legalDongName: seed.dongName,
      jibun,
      address: `충청북도 ${seed.regionName} ${seed.dongName} ${jibun}`,
      buildingName: seed.name,
      mainUseName: seed.use,
      detailUseName: seed.detailUse,
      permitType: seed.permitType,
      permitDate,
      platAreaM2: seed.platArea,
      totalFloorAreaM2: seed.totalArea,
      buildingAreaM2: seed.buildingArea,
      floorCount: seed.floors,
      sourceStatus: "mock",
      lat: center.lat + seed.latOffset,
      lng: center.lng + seed.lngOffset,
    } satisfies BuildingRecord;
  });
}

export const MOCK_DISCLAIMER =
  "목업 데이터: 실제 건축물·업소 정보가 아닙니다. 외부 API 키를 설정하면 실데이터로 대체됩니다.";
