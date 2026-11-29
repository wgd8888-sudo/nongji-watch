import { describe, expect, it } from "vitest";
import { addressMatches, decidePoiMatch } from "../adapters/poi/name-match";

describe("POI 주소·상호 매칭", () => {
  it("지번은 숫자 경계까지 맞아야 한다", () => {
    expect(addressMatches("충북 진천군 덕산읍 용몽리 379", "용몽리", "379")).toBe(true);
    expect(addressMatches("충북 진천군 덕산읍 용몽리 379-1", "용몽리", "379")).toBe(false);
    expect(addressMatches("충북 진천군 덕산읍 용몽리 1379", "용몽리", "379")).toBe(false);
    expect(addressMatches("충북 음성군 감곡면 용몽리 379", "용몽리", "379")).toBe(true);
  });

  it("상호가 없으면 지번 주소 일치만으로 검증한다", () => {
    const decision = decidePoiMatch({
      queryName: "용몽리 379",
      placeName: "천씨씨커피 진천덕산점",
      placeAddress: "충북 진천군 덕산읍 용몽리 379",
      distanceM: null,
      legalDongName: "용몽리",
      jibun: "379",
      queryHasName: false,
    });
    expect(decision.matched).toBe(true);
    expect(decision.reason).toContain("지번 주소 일치");
  });

  it("상호가 있으면 상호 유사도가 낮을 때 매칭하지 않는다", () => {
    const decision = decidePoiMatch({
      queryName: "성석 카페 온달",
      placeName: "천씨씨커피 진천덕산점",
      placeAddress: "충북 진천군 덕산읍 용몽리 379",
      distanceM: null,
      legalDongName: "용몽리",
      jibun: "379",
      queryHasName: true,
    });
    expect(decision.matched).toBe(false);
  });
});
