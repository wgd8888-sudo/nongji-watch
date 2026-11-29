import { describe, expect, it } from "vitest";
import { SIGUNGU_CENTERS, findSigunguCenter, sigunguLabel, sigunguName } from "../config/sigungu-coords";
import { KOREA_BOUNDS, findNearbyRegions, isInKorea } from "../nearby";
import { ensureRegion } from "../config/regions";

describe("전국 시군구 중심 좌표 표", () => {
  it("전국 기초자치단체·일반구를 빠짐없이 담는다", () => {
    expect(SIGUNGU_CENTERS.length).toBe(269);
    const codes = SIGUNGU_CENTERS.map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^\d{5}$/);
  });

  it("모든 좌표가 대한민국 범위 안의 실제 값이다", () => {
    for (const entry of SIGUNGU_CENTERS) {
      expect(isInKorea(entry.lat, entry.lng)).toBe(true);
      expect(entry.name.length).toBeGreaterThan(0);
      expect(entry.sido.length).toBeGreaterThan(0);
    }
  });

  it("진천군·음성군·증평군 좌표가 실제 위치와 맞는다", () => {
    // 진천군 중심은 진천읍 일대(36.85~36.92, 127.38~127.50), 음성군 중심은 음성·금왕 일대
    const jincheon = findSigunguCenter("43750");
    expect(jincheon?.name).toBe("진천군");
    expect(jincheon?.lat).toBeGreaterThan(36.8);
    expect(jincheon?.lat).toBeLessThan(36.95);
    expect(jincheon?.lng).toBeGreaterThan(127.38);
    expect(jincheon?.lng).toBeLessThan(127.5);

    const eumseong = findSigunguCenter("43770");
    expect(eumseong?.name).toBe("음성군");
    expect(eumseong?.sido).toBe("충청북도");

    const jeungpyeong = findSigunguCenter("43745");
    expect(jeungpyeong?.name).toBe("증평군");
    expect(jeungpyeong?.lat).toBeGreaterThan(36.75);
    expect(jeungpyeong?.lat).toBeLessThan(36.85);
  });

  it("일반구가 있는 시는 구 단위와 상위 시 코드가 모두 있다", () => {
    expect(findSigunguCenter("41111")?.name).toBe("수원시 장안구");
    expect(findSigunguCenter("41110")?.name).toBe("수원시");
    expect(findSigunguCenter("43111")?.name).toBe("청주시 상당구");
    expect(findSigunguCenter("48125")?.name).toBe("창원시 마산합포구");
  });

  it("코드가 아니면 undefined, 이름 조회는 fallback을 쓴다", () => {
    expect(findSigunguCenter("abc")).toBeUndefined();
    expect(findSigunguCenter("4375")).toBeUndefined();
    expect(sigunguName("43750")).toBe("진천군");
    expect(sigunguName("99999", "알 수 없음")).toBe("알 수 없음");
    expect(sigunguLabel("43770")).toBe("충청북도 음성군");
  });

  it("설정 목록 밖 시군구도 실행용 Region으로 만든다", () => {
    const jeungpyeong = ensureRegion("43745");
    expect(jeungpyeong.name).toBe("증평군");
    expect(jeungpyeong.sido).toBe("충청북도");
    expect(jeungpyeong.center?.lat).toBeGreaterThan(36.7);
    // 설정 목록에 있는 지역은 기존 정의를 그대로 쓴다.
    expect(ensureRegion("43750").center).toEqual({ lat: 36.8554, lng: 127.4357 });
    expect(ensureRegion("12345").name).toBe("12345");
  });
});

describe("인근 시군구 계산", () => {
  const eumseongEup = { lat: 36.939, lng: 127.69 };

  it("코드 없이도 가장 가까운 시군구를 현재 지역으로 추정한다", () => {
    const result = findNearbyRegions(eumseongEup.lat, eumseongEup.lng);
    expect(result.current?.code).toBe("43770");
    expect(result.current?.name).toBe("음성군");
    expect(result.approximated).toBe(true);
  });

  it("확인된 현재 시군구는 제외하고 거리순 인근 4곳을 돌려준다", () => {
    const result = findNearbyRegions(eumseongEup.lat, eumseongEup.lng, { currentCode: "43770" });
    expect(result.current?.code).toBe("43770");
    expect(result.approximated).toBe(false);
    expect(result.nearby).toHaveLength(4);
    expect(result.nearby.map((entry) => entry.code)).not.toContain("43770");
    // 진천군·증평군·충주시는 음성군 인근이다.
    const codes = result.nearby.map((entry) => entry.code);
    expect(codes).toContain("43750");
    expect(codes).toContain("43745");
    expect(codes).toContain("43130");
    // 가까운 순 정렬
    const distances = result.nearby.map((entry) => entry.distanceKm);
    expect([...distances].sort((a, b) => a - b)).toEqual(distances);
    expect(distances[0]).toBeGreaterThan(0);
    expect(distances.every((value) => value <= 40)).toBe(true);
  });

  it("현재 지역이 진천군이어도 인근 목록에서 진천군을 빼고 계산한다", () => {
    const result = findNearbyRegions(eumseongEup.lat, eumseongEup.lng, { currentCode: "43750" });
    expect(result.current?.code).toBe("43750");
    expect(result.nearby.map((entry) => entry.code)).not.toContain("43750");
    expect(result.nearby[0].code).toBe("43770");
  });

  it("개수·반경 옵션을 지킨다", () => {
    const limited = findNearbyRegions(eumseongEup.lat, eumseongEup.lng, { currentCode: "43770", limit: 2 });
    expect(limited.nearby).toHaveLength(2);

    const wide = findNearbyRegions(eumseongEup.lat, eumseongEup.lng, { currentCode: "43770", radiusKm: 40 });
    expect(wide.nearby.every((entry) => entry.distanceKm <= 40)).toBe(true);
    expect(wide.extended).toBe(false);

    // 반경 안에 인근이 없으면 가까운 곳으로 채우고 확장 표시를 남긴다.
    const narrow = findNearbyRegions(eumseongEup.lat, eumseongEup.lng, { currentCode: "43770", radiusKm: 10 });
    expect(narrow.nearby.length).toBeGreaterThan(0);
    expect(narrow.nearby.every((entry) => entry.distanceKm > 10)).toBe(true);
    expect(narrow.extended).toBe(true);
  });

  it("대한민국 밖 좌표는 현재 지역·인근을 비운다", () => {
    for (const point of [
      { lat: 35.6812, lng: 139.7671 }, // 도쿄
      { lat: 40.7128, lng: -74.006 }, // 뉴욕
      { lat: 0, lng: 0 },
    ]) {
      const result = findNearbyRegions(point.lat, point.lng);
      expect(result.current).toBeNull();
      expect(result.nearby).toEqual([]);
    }
    expect(isInKorea(33.4996, 126.5312)).toBe(true); // 제주
    expect(isInKorea(KOREA_BOUNDS.minLat, KOREA_BOUNDS.maxLng)).toBe(true);
  });
});
