import { describe, expect, it } from "vitest";
import {
  SCORE_WEIGHTS,
  SCORING_VERSION,
  densityPoints,
  farmlandCountPoints,
  gradeOf,
  poiPoints,
  riceFieldPoints,
  scoreCandidate,
  sitePoints,
} from "../scoring";
import { siteAnalysisOf } from "../site-analysis";

const poi = (matchedCount: number) => ({ matchedCount, status: "verified" as const });

describe("우선순위 스코어링", () => {
  it("가중치 합계는 100점이고 산식 버전이 붙는다", () => {
    const total = Object.values(SCORE_WEIGHTS).reduce((sum, value) => sum + value, 0);
    expect(total).toBe(100);
    expect(SCORING_VERSION).toBe(2);
  });

  it("지도 매칭 수에 따라 가점이 커진다", () => {
    expect(poiPoints(0)).toBe(0);
    expect(poiPoints(1)).toBe(8);
    expect(poiPoints(2)).toBe(15);
    expect(poiPoints(3)).toBe(20);
    expect(poiPoints(5)).toBe(20);
  });

  it("연면적/대지면적 비율 구간을 반영한다", () => {
    expect(densityPoints(100, 300).points).toBe(20);
    expect(densityPoints(100, 200).points).toBe(17);
    expect(densityPoints(100, 120).points).toBe(13);
    expect(densityPoints(100, 80).points).toBe(8);
    expect(densityPoints(100, 30).points).toBe(3);
    expect(densityPoints(0, 100).points).toBe(0);
  });

  it("인접 필지 수 가점은 25점에서 상한", () => {
    expect(farmlandCountPoints(0)).toBe(0);
    expect(farmlandCountPoints(1)).toBe(9);
    expect(farmlandCountPoints(2)).toBe(15);
    expect(farmlandCountPoints(3)).toBe(20);
    expect(farmlandCountPoints(6)).toBe(25);
  });

  it("전 포함 시 가장 높은 가중치를 준다", () => {
    expect(riceFieldPoints(["전", "답"]).points).toBe(20);
    expect(riceFieldPoints(["답"]).points).toBe(12);
    expect(riceFieldPoints(["과"]).points).toBe(6);
    expect(riceFieldPoints(["대", null]).points).toBe(0);
  });

  it("건폐율이 높을수록(대지 여유가 적을수록) 가점이 크다", () => {
    expect(sitePoints(siteAnalysisOf({ platAreaM2: 100, buildingAreaM2: 80 })).points).toBe(15);
    expect(sitePoints(siteAnalysisOf({ platAreaM2: 100, buildingAreaM2: 60 })).points).toBe(11);
    expect(sitePoints(siteAnalysisOf({ platAreaM2: 100, buildingAreaM2: 40 })).points).toBe(7);
    expect(sitePoints(siteAnalysisOf({ platAreaM2: 100, buildingAreaM2: 10 })).points).toBe(3);
  });

  it("건축면적을 모르면 대지 여유 가점을 주지 않는다(0점 처리)", () => {
    expect(sitePoints(siteAnalysisOf({ platAreaM2: 150, buildingAreaM2: 0 })).points).toBe(0);
    expect(sitePoints(siteAnalysisOf({ platAreaM2: 150 })).points).toBe(0);
    expect(sitePoints(siteAnalysisOf({ platAreaM2: 0, buildingAreaM2: 10 })).points).toBe(0);
    expect(sitePoints(null).points).toBe(0);
  });

  it("모든 조건이 최대면 100점", () => {
    const result = scoreCandidate({
      poi: poi(3),
      platAreaM2: 100,
      totalFloorAreaM2: 300,
      buildingAreaM2: 70,
      farmlands: [
        { jimok: "전", distanceM: 8 },
        { jimok: "답", distanceM: 12 },
        { jimok: "답", distanceM: 18 },
        { jimok: "과", distanceM: 22 },
      ],
    });
    expect(result.score).toBe(100);
    expect(result.grade).toBe("high");
    expect(result.factors).toHaveLength(5);
    expect(result.factors.reduce((sum, f) => sum + f.points, 0)).toBe(100);
    expect(result.version).toBe(2);
  });

  it("조건이 없으면 0점", () => {
    const result = scoreCandidate({
      poi: poi(0),
      platAreaM2: 150,
      totalFloorAreaM2: 0,
      farmlands: [],
    });
    expect(result.score).toBe(0);
    expect(result.grade).toBe("low");
  });

  it("등급 경계값을 지킨다", () => {
    expect(gradeOf(70)).toBe("high");
    expect(gradeOf(69)).toBe("medium");
    expect(gradeOf(45)).toBe("medium");
    expect(gradeOf(44)).toBe("low");
  });

  it("산출 근거에 항목별 점수와 최대치가 담긴다", () => {
    const result = scoreCandidate({
      poi: poi(1),
      platAreaM2: 120,
      totalFloorAreaM2: 180,
      buildingAreaM2: 84,
      farmlands: [{ jimok: "답", distanceM: 15 }],
    });
    const keys = result.factors.map((f) => f.key);
    expect(keys).toEqual(["poi", "density", "site", "farmlandCount", "riceField"]);
    expect(result.factors.find((f) => f.key === "poi")?.maxPoints).toBe(20);
    expect(result.factors.find((f) => f.key === "site")?.maxPoints).toBe(15);
    expect(result.factors.find((f) => f.key === "site")?.detail).toContain("건폐율 70%");
    expect(result.factors.find((f) => f.key === "riceField")?.detail).toContain("답");
  });

  it("대지 여유가 넓으면 넘친 차량은 의도적 확장 정황으로 설명한다", () => {
    const result = scoreCandidate({
      poi: poi(2),
      platAreaM2: 600,
      totalFloorAreaM2: 120,
      buildingAreaM2: 60,
      farmlands: [{ jimok: "전", distanceM: 3 }],
    });
    const detail = result.factors.find((f) => f.key === "site")?.detail ?? "";
    expect(detail).toContain("여유 540㎡");
    expect(detail).toContain("의도적 확장 정황");
  });

  it("옛 문서처럼 건축면적이 없어도 예외 없이 항목이 채워진다", () => {
    const result = scoreCandidate({
      poi: poi(1),
      platAreaM2: 200,
      totalFloorAreaM2: 150,
      farmlands: [{ jimok: "답", distanceM: 20 }],
    });
    const site = result.factors.find((f) => f.key === "site");
    expect(site?.points).toBe(0);
    expect(site?.detail).toContain("건축면적 미확인");
    expect(result.score).toBeGreaterThan(0);
  });
});
