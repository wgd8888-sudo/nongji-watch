import { describe, expect, it } from "vitest";
import {
  densityPoints,
  farmlandCountPoints,
  gradeOf,
  poiPoints,
  riceFieldPoints,
  scoreCandidate,
} from "../scoring";

const poi = (matchedCount: number) => ({ matchedCount, status: "verified" as const });

describe("우선순위 스코어링", () => {
  it("지도 매칭 수에 따라 가점이 커진다", () => {
    expect(poiPoints(0)).toBe(0);
    expect(poiPoints(1)).toBe(12);
    expect(poiPoints(2)).toBe(22);
    expect(poiPoints(3)).toBe(30);
    expect(poiPoints(5)).toBe(30);
  });

  it("연면적/대지면적 비율 구간을 반영한다", () => {
    expect(densityPoints(100, 300).points).toBe(25);
    expect(densityPoints(100, 200).points).toBe(21);
    expect(densityPoints(100, 120).points).toBe(16);
    expect(densityPoints(100, 80).points).toBe(10);
    expect(densityPoints(100, 30).points).toBe(4);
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

  it("모든 조건이 최대면 100점", () => {
    const result = scoreCandidate({
      poi: poi(3),
      platAreaM2: 100,
      totalFloorAreaM2: 300,
      farmlands: [
        { jimok: "전", distanceM: 8 },
        { jimok: "답", distanceM: 12 },
        { jimok: "답", distanceM: 18 },
        { jimok: "과", distanceM: 22 },
      ],
    });
    expect(result.score).toBe(100);
    expect(result.grade).toBe("high");
    expect(result.factors).toHaveLength(4);
    expect(result.factors.reduce((sum, f) => sum + f.points, 0)).toBe(100);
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
      farmlands: [{ jimok: "답", distanceM: 15 }],
    });
    const keys = result.factors.map((f) => f.key);
    expect(keys).toEqual(["poi", "density", "farmlandCount", "riceField"]);
    expect(result.factors.find((f) => f.key === "poi")?.maxPoints).toBe(30);
    expect(result.factors.find((f) => f.key === "riceField")?.detail).toContain("답");
  });
});
