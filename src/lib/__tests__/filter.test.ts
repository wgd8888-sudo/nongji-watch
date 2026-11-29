import { describe, expect, it } from "vitest";
import {
  classifySmallFacility,
  filterSmallFacilities,
  isNeighborhoodFacility,
  m2ToPyeong,
  normalizeJimok,
  selectAdjacentFarmlands,
} from "../filter";
import { M2_PER_PYEONG } from "../constants";
import type { BuildingRecord } from "../types";

function record(partial: Partial<BuildingRecord>): BuildingRecord {
  return {
    sourceId: "T-1",
    pnu: "4375025000104120003",
    legalDongCode: "4375025000",
    sigunguCode: "43750",
    legalDongName: "성석리",
    jibun: "412-3",
    address: "충청북도 진천군 성석리 412-3",
    buildingName: "테스트 카페",
    mainUseName: "제2종근린생활시설",
    detailUseName: "휴게음식점",
    permitType: "허가",
    permitDate: "2026-01-10",
    platAreaM2: 150,
    totalFloorAreaM2: 220,
    buildingAreaM2: 90,
    floorCount: 2,
    sourceStatus: "verified",
    lat: null,
    lng: null,
    ...partial,
  };
}

describe("소규모 근린생활시설 필터", () => {
  it("평↔㎡ 환산이 맞다", () => {
    expect(m2ToPyeong(M2_PER_PYEONG * 30)).toBeCloseTo(30, 1);
    expect(m2ToPyeong(661)).toBeCloseTo(200, 1);
  });

  it("제1종·제2종 근린생활시설만 통과한다", () => {
    expect(isNeighborhoodFacility(record({ mainUseName: "제1종근린생활시설" }))).toBe(true);
    expect(isNeighborhoodFacility(record({ mainUseName: "제2종근린생활시설" }))).toBe(true);
    expect(isNeighborhoodFacility(record({ mainUseName: "창고시설" }))).toBe(false);
    expect(isNeighborhoodFacility(record({ mainUseName: "공동주택" }))).toBe(false);
  });

  it("기본 범위(99~661㎡) 경계값을 포함한다", () => {
    const filter = { minPlatAreaM2: 99, maxPlatAreaM2: 661 };
    expect(classifySmallFacility(record({ platAreaM2: 99 }), filter).passed).toBe(true);
    expect(classifySmallFacility(record({ platAreaM2: 661 }), filter).passed).toBe(true);
    expect(classifySmallFacility(record({ platAreaM2: 98 }), filter).passed).toBe(false);
    expect(classifySmallFacility(record({ platAreaM2: 662 }), filter).passed).toBe(false);
  });

  it("탈락 사유를 돌려준다", () => {
    const filter = { minPlatAreaM2: 99, maxPlatAreaM2: 661 };
    expect(classifySmallFacility(record({ mainUseName: "창고시설" }), filter).reason).toContain("근린생활시설");
    expect(classifySmallFacility(record({ platAreaM2: 1240 }), filter).reason).toContain("상한");
    expect(classifySmallFacility(record({ platAreaM2: 0 }), filter).reason).toContain("정보 없음");
  });

  it("통과/탈락을 나눠 반환한다", () => {
    const filter = { minPlatAreaM2: 99, maxPlatAreaM2: 661 };
    const { passed, rejected } = filterSmallFacilities(
      [
        record({ sourceId: "A", platAreaM2: 150 }),
        record({ sourceId: "B", platAreaM2: 1200 }),
        record({ sourceId: "C", mainUseName: "창고시설" }),
      ],
      filter,
    );
    expect(passed.map((r) => r.sourceId)).toEqual(["A"]);
    expect(rejected).toHaveLength(2);
  });
});

describe("인접 농지 1:N 선택", () => {
  const source = "4375025000104120003";
  const parcels = [
    { pnu: source, jimok: "전", distanceM: 0, areaM2: 100 },
    { pnu: "4375025000104130001", jimok: "전", distanceM: 12.5, areaM2: 900 },
    { pnu: "4375025000104140002", jimok: "답", distanceM: 24, areaM2: 1200 },
    { pnu: "4375025000104150003", jimok: "과", distanceM: 29.4, areaM2: 700 },
    { pnu: "4375025000104160004", jimok: "대", distanceM: 10, areaM2: 300 },
    { pnu: "4375025000104170005", jimok: "전", distanceM: 31, areaM2: 500 },
  ];

  it("자기 필지(동일 PNU)를 제외한다", () => {
    const selected = selectAdjacentFarmlands(parcels, source, 30);
    expect(selected.some((p) => p.pnu === source)).toBe(false);
  });

  it("반경 30m 이내 전·답·과만 남기고 거리순 정렬한다", () => {
    const selected = selectAdjacentFarmlands(parcels, source, 30);
    expect(selected.map((p) => p.jimok)).toEqual(["전", "답", "과"]);
    expect(selected.map((p) => p.distanceM)).toEqual([12.5, 24, 29.4]);
  });

  it("반경 25m로 좁히면 먼 필지가 빠진다", () => {
    const selected = selectAdjacentFarmlands(parcels, source, 25);
    expect(selected).toHaveLength(2);
    expect(selected.map((p) => p.distanceM)).toEqual([12.5, 24]);
  });

  it("지목 문자열을 전·답·과로 정규화한다", () => {
    expect(normalizeJimok("전")).toBe("전");
    expect(normalizeJimok("답")).toBe("답");
    expect(normalizeJimok("과수원")).toBe("과");
    expect(normalizeJimok("대")).toBeNull();
    expect(normalizeJimok("")).toBeNull();
  });
});
