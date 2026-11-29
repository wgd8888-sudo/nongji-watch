import { describe, expect, it } from "vitest";
import {
  candidateSearchText,
  cleanName,
  hasBuildingName,
  matchesNameFilter,
  parseNameFilter,
  resolveDisplayName,
} from "../display-name";
import { NO_BUILDING_NAME } from "../constants";

describe("대표 상호 결정", () => {
  it("인허가 상호가 있으면 그대로 대표로 쓴다", () => {
    const display = resolveDisplayName({ buildingName: "성석 카페 온달", poi: { primaryName: "성석 카페 온달" } });
    expect(display.name).toBe("성석 카페 온달");
    expect(display.source).toBe("permit");
    expect(display.hasName).toBe(true);
  });

  it("인허가 상호가 없어도 지도 POI 상호가 있으면 대표로 올린다", () => {
    const display = resolveDisplayName({
      buildingName: NO_BUILDING_NAME,
      poi: { primaryName: "천씨씨커피 진천덕산점" },
    });
    expect(display.name).toBe("천씨씨커피 진천덕산점");
    expect(display.source).toBe("poi");
    expect(display.permitName).toBeNull();
    expect(display.poiName).toBe("천씨씨커피 진천덕산점");
    expect(display.hasName).toBe(true);
    expect(hasBuildingName({ buildingName: "(상호없음)", poi: { primaryName: "천씨씨커피 진천덕산점" } })).toBe(true);
  });

  it("인허가 상호와 지도 상호가 다르면 둘 다 남긴다", () => {
    const display = resolveDisplayName({ buildingName: "온달카페", poi: { primaryName: "성석 카페 온달" } });
    expect(display.name).toBe("온달카페");
    expect(display.permitName).toBe("온달카페");
    expect(display.poiName).toBe("성석 카페 온달");
  });

  it("둘 다 없으면 자리표시자를 쓴다", () => {
    for (const input of [
      { buildingName: NO_BUILDING_NAME, poi: { primaryName: null } },
      { buildingName: "   ", poi: null },
      { buildingName: null },
      { buildingName: "( 상호 없음 )", poi: { primaryName: "  " } },
      {},
    ]) {
      const display = resolveDisplayName(input);
      expect(display.name).toBe(NO_BUILDING_NAME);
      expect(display.source).toBe("none");
      expect(display.hasName).toBe(false);
    }
  });

  it("자리표시자·공백은 상호로 치지 않는다", () => {
    expect(cleanName("(상호 없음)")).toBeNull();
    expect(cleanName("( 상호 없음 )")).toBeNull();
    expect(cleanName("  ")).toBeNull();
    expect(cleanName("천씨씨커피")).toBe("천씨씨커피");
  });
});

describe("상호 필터", () => {
  const named = { buildingName: "성석 카페 온달", poi: { primaryName: "성석 카페 온달" } };
  const onlyPoi = { buildingName: NO_BUILDING_NAME, poi: { primaryName: "천씨씨커피 진천덕산점" } };
  const nameless = { buildingName: NO_BUILDING_NAME, poi: { primaryName: null } };

  it("전체는 모두 통과한다", () => {
    for (const candidate of [named, onlyPoi, nameless]) expect(matchesNameFilter(candidate, "all")).toBe(true);
  });

  it("상호 있음만: 인허가 상호 또는 지도 상호가 있으면 포함", () => {
    expect(matchesNameFilter(named, "with")).toBe(true);
    expect(matchesNameFilter(onlyPoi, "with")).toBe(true);
    expect(matchesNameFilter(nameless, "with")).toBe(false);
  });

  it("상호 없음만: 두 곳 모두 상호가 없을 때만 포함", () => {
    expect(matchesNameFilter(onlyPoi, "without")).toBe(false);
    expect(matchesNameFilter(nameless, "without")).toBe(true);
  });

  it("URL 쿼리 값을 해석한다", () => {
    expect(parseNameFilter("with")).toBe("with");
    expect(parseNameFilter("without")).toBe("without");
    expect(parseNameFilter("0")).toBe("without");
    expect(parseNameFilter(null)).toBe("all");
    expect(parseNameFilter("아무거나")).toBe("all");
  });
});

describe("검색 문자열", () => {
  it("지도 POI 상호·업종도 검색 대상에 포함한다", () => {
    const text = candidateSearchText({
      buildingName: NO_BUILDING_NAME,
      poi: { primaryName: "천씨씨커피 진천덕산점", primaryCategory: "카페" },
      address: "충북 진천군 덕산읍 용몽리 379",
      jibun: "379",
      legalDongName: "용몽리",
      sigunguName: "진천군",
      mainUseName: "제2종근린생활시설",
    });
    expect(text).toContain("천씨씨커피 진천덕산점");
    expect(text).toContain("카페");
    expect(text).toContain("용몽리");
    expect(text).not.toContain(NO_BUILDING_NAME);
  });
});
