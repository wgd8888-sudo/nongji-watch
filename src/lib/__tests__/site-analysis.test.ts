import { describe, expect, it } from "vitest";
import {
  PARKING_AREA_PER_CAR_M2,
  SITE_OPEN_LEVEL_LABEL,
  siteAnalysisOf,
  siteOpenLevelOf,
} from "../site-analysis";

describe("대지 여유 분석 (건폐율·여유면적)", () => {
  it("건폐율·여유면적·주차 수용 대수를 계산한다", () => {
    const site = siteAnalysisOf({ platAreaM2: 300, buildingAreaM2: 60 });
    expect(site.valid).toBe(true);
    expect(site.footprintKnown).toBe(true);
    expect(site.openAreaM2).toBe(240);
    expect(site.coverageRatio).toBeCloseTo(0.2, 5);
    expect(site.coveragePercent).toBe(20);
    expect(site.cars).toBe(Math.floor(240 / PARKING_AREA_PER_CAR_M2));
    expect(site.level).toBe("open");
    expect(site.levelLabel).toBe(SITE_OPEN_LEVEL_LABEL.open);
    expect(site.basis).toContain("건폐율 20%");
    expect(site.basis).toContain(`${PARKING_AREA_PER_CAR_M2}㎡/대`);
  });

  it("건폐율 구간 경계값을 지킨다", () => {
    expect(siteOpenLevelOf(0.69)).toBe("limited");
    expect(siteOpenLevelOf(0.7)).toBe("tight");
    expect(siteOpenLevelOf(0.5)).toBe("limited");
    expect(siteOpenLevelOf(0.49)).toBe("balanced");
    expect(siteOpenLevelOf(0.3)).toBe("balanced");
    expect(siteOpenLevelOf(0.299)).toBe("open");
    expect(siteOpenLevelOf(0)).toBe("open");
  });

  it("건축면적이 없으면 대지 전체를 여유면적으로 보고 건폐율은 미산출로 둔다", () => {
    const site = siteAnalysisOf({ platAreaM2: 300, buildingAreaM2: 0 });
    expect(site.valid).toBe(true);
    expect(site.footprintKnown).toBe(false);
    expect(site.openAreaM2).toBe(300);
    expect(site.cars).toBe(10);
    expect(site.level).toBeNull();
    expect(site.levelLabel).toBeNull();
    expect(site.basis).toContain("건축면적 미확인");
  });

  it("건축면적이 대지보다 커도 여유면적은 0 아래로 내려가지 않는다", () => {
    const site = siteAnalysisOf({ platAreaM2: 100, buildingAreaM2: 150 });
    expect(site.footprintM2).toBe(100);
    expect(site.openAreaM2).toBe(0);
    expect(site.cars).toBe(0);
    expect(site.coveragePercent).toBe(100);
    expect(site.level).toBe("tight");
    expect(site.parkingNote).toContain("여유가 거의 없음");
  });

  it("대지면적이 없거나 깨졌으면 계산 불가로 돌려준다", () => {
    for (const input of [null, undefined, {}, { platAreaM2: 0 }, { platAreaM2: Number.NaN }, { platAreaM2: -5 }]) {
      const site = siteAnalysisOf(input as Parameters<typeof siteAnalysisOf>[0]);
      expect(site.valid).toBe(false);
      expect(site.cars).toBe(0);
      expect(site.level).toBeNull();
      expect(site.basis).toContain("정보 없음");
    }
  });

  it("소수 면적도 한 자리까지 반올림해 보여 준다", () => {
    const site = siteAnalysisOf({ platAreaM2: 168.44, buildingAreaM2: 92.06 });
    expect(site.openAreaM2).toBe(76.4);
    expect(site.coveragePercent).toBe(54.7);
    expect(site.level).toBe("limited");
  });
});
