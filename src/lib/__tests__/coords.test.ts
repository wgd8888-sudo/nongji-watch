import { describe, expect, it } from "vitest";
import {
  candidateCoordinate,
  candidateCoordinateOf,
  coordPointText,
  coordSourceText,
  hasCandidateCoordinate,
  poiPointOf,
  shouldKeepExistingCoordinate,
  validPoint,
} from "../coords";
import type { PoiProviderResult, PoiSummary } from "../types";

function provider(overrides: Partial<PoiProviderResult> = {}): PoiProviderResult {
  return {
    provider: "kakao",
    status: "verified",
    matchedName: "천씨씨커피 진천덕산점",
    category: "카페",
    address: "충북 진천군 덕산읍 용몽리 379",
    distanceM: 3.4,
    nameSimilarity: 0.92,
    message: "지번 주소 일치",
    checkedAt: "2026-12-07T00:00:00.000Z",
    ...overrides,
  };
}

function poi(providers: PoiProviderResult[]): PoiSummary {
  return {
    status: providers.some((item) => item.status === "verified") ? "verified" : "manual_needed",
    matchedCount: providers.filter((item) => item.status === "verified").length,
    respondedCount: providers.length,
    primaryName: providers[0]?.matchedName ?? null,
    primaryCategory: providers[0]?.category ?? null,
    providers,
    checkedAt: "2026-12-07T00:00:00.000Z",
  };
}

describe("후보 좌표", () => {
  it("쓸 수 있는 좌표만 통과시킨다", () => {
    expect(validPoint(36.91, 127.51)).toEqual({ lat: 36.91, lng: 127.51 });
    expect(validPoint(null, 127.51)).toBeNull();
    expect(validPoint(Number.NaN, 127.51)).toBeNull();
    expect(validPoint(0, 0)).toBeNull();
    expect(validPoint(91, 127.51)).toBeNull();
    expect(validPoint(36.91, 181)).toBeNull();
  });

  it("실영업으로 매칭된 제공자의 장소 좌표만 쓴다 (카카오 우선)", () => {
    const picked = poiPointOf(
      poi([
        provider({ provider: "naver", lat: 36.8, lng: 127.4 }),
        provider({ provider: "kakao", lat: 36.9, lng: 127.5 }),
      ]),
    );
    expect(picked?.provider).toBe("kakao");
    expect(picked?.point).toEqual({ lat: 36.9, lng: 127.5 });

    // 매칭되지 않은(manual_needed) 결과의 좌표는 다른 지점일 수 있으므로 쓰지 않는다.
    expect(poiPointOf(poi([provider({ status: "manual_needed", lat: 36.9, lng: 127.5 })]))).toBeNull();
    expect(poiPointOf(poi([provider({ lat: null, lng: null })]))).toBeNull();
    expect(poiPointOf(null)).toBeNull();
  });

  it("장소 좌표가 없으면 주소 지오코딩 좌표를 쓴다", () => {
    const place = candidateCoordinateOf({ poi: poi([provider({ lat: 36.9, lng: 127.5 })]), lat: 36.8, lng: 127.4 });
    expect(place).toEqual({ lat: 36.9, lng: 127.5, coordSource: "kakao", coordPrecision: "place" });

    const address = candidateCoordinateOf({ poi: poi([]), lat: 36.8, lng: 127.4 });
    expect(address).toEqual({ lat: 36.8, lng: 127.4, coordSource: "kakao", coordPrecision: "address" });

    expect(candidateCoordinateOf({ poi: poi([]), lat: null, lng: null })).toBeNull();
  });

  it("저장된 문서에서 좌표를 읽고, 옛 문서는 없음으로 본다", () => {
    expect(candidateCoordinate({ lat: 36.9, lng: 127.5, coordSource: "kakao", coordPrecision: "place" })).toEqual({
      lat: 36.9,
      lng: 127.5,
      coordSource: "kakao",
      coordPrecision: "place",
    });
    // 출처 필드가 없는 옛 문서도 좌표가 있으면 쓴다.
    expect(candidateCoordinate({ lat: 36.9, lng: 127.5 })).toMatchObject({ lat: 36.9, coordSource: "kakao" });
    expect(candidateCoordinate({ lat: null, lng: null })).toBeNull();
    expect(hasCandidateCoordinate({ lat: 36.9, lng: 127.5 })).toBe(true);
    expect(hasCandidateCoordinate({ lat: 0, lng: 0 })).toBe(false);
  });

  it("출처 문구를 구분한다", () => {
    expect(coordSourceText("kakao", "place")).toBe("카카오 장소 검색");
    expect(coordSourceText("kakao", "address")).toBe("카카오 주소 검색");
    expect(coordSourceText("kakao")).toBe("카카오 지도·주소");
    expect(coordSourceText("parcel")).toBe("필지 좌표");
    expect(coordPointText({ lat: 36.9104351234, lng: 127.5167991234 })).toBe("36.910435, 127.516799");
    expect(coordPointText(null)).toBeNull();
  });

  it("기존 좌표를 잃지 않는다 — 새 결과에 없거나 정밀도가 낮아질 때", () => {
    const place = { lat: 36.9, lng: 127.5, coordSource: "kakao" as const, coordPrecision: "place" as const };
    expect(shouldKeepExistingCoordinate(place, { lat: null, lng: null })).toBe(true);
    expect(
      shouldKeepExistingCoordinate(place, { lat: 36.8, lng: 127.4, coordSource: "kakao", coordPrecision: "address" }),
    ).toBe(true);
    // 새 장소 좌표는 더 정확하므로 교체한다.
    expect(shouldKeepExistingCoordinate(place, { lat: 36.7, lng: 127.3, coordSource: "kakao", coordPrecision: "place" })).toBe(
      false,
    );
    // 기존 좌표가 없으면 유지할 것도 없다.
    expect(shouldKeepExistingCoordinate({ lat: null, lng: null }, place)).toBe(false);
  });
});
