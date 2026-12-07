import { describe, expect, it } from "vitest";
import {
  candidateMapLinks,
  kakaoMapPointUrl,
  kakaoMapSearchUrl,
  kakaoRoadviewUrl,
  mapQueryOf,
  nearestParcelWithPoint,
  parcelMapLinks,
  validPoint,
} from "../map-links";
import type { Candidate, FarmlandParcel } from "../types";

function parcel(overrides: Partial<FarmlandParcel> = {}): FarmlandParcel {
  return {
    pnu: "4375025330101060002",
    legalDongCode: "4375025330",
    legalDongName: "용몽리",
    jibun: "106-2",
    jimok: "전",
    areaM2: 2117.4,
    distanceM: 0,
    lat: 36.910435,
    lng: 127.516799,
    sourceStatus: "verified",
    ...overrides,
  };
}

function candidate(overrides: Partial<Candidate> & { lat?: number | null; lng?: number | null } = {}): Candidate {
  return {
    id: "4375025330103790000",
    pnu: "4375025330103790000",
    sigunguCode: "43750",
    sigunguName: "진천군",
    legalDongCode: "4375025330",
    legalDongName: "용몽리",
    jibun: "379",
    address: "충청북도 진천군 덕산읍 용몽리 379번지",
    buildingName: "(상호 없음)",
    mainUseName: "제1종근린생활시설",
    detailUseName: "휴게음식점",
    permitType: "허가",
    permitDate: "2025-08-01",
    platAreaM2: 210.5,
    totalFloorAreaM2: 180.2,
    buildingAreaM2: 90.1,
    floorCount: 1,
    platAreaPyeong: 63.7,
    poi: {
      status: "verified",
      matchedCount: 1,
      respondedCount: 1,
      primaryName: "천씨씨커피 진천덕산점",
      primaryCategory: "카페",
      providers: [],
      checkedAt: "2026-12-01T00:00:00.000Z",
    },
    farmlands: [parcel({ distanceM: 12.5 }), parcel({ pnu: "4375025330101060003", jibun: "106-3", distanceM: 0 })],
    farmlandStats: { total: 2, jeon: 2, dap: 0, gwa: 0, areaM2: 3000, nearestM: 0 },
    score: { score: 61, grade: "high", factors: [] },
    sourceStatus: "verified",
    firstSeenAt: "2026-12-01T00:00:00.000Z",
    lastSeenAt: "2026-12-01T00:00:00.000Z",
    seenCount: 1,
    lastRunId: "run-1",
    ...overrides,
  };
}

describe("지도 링크 유틸", () => {
  it("쓸 수 있는 좌표만 통과시킨다", () => {
    expect(validPoint(36.91, 127.51)).toEqual({ lat: 36.91, lng: 127.51 });
    expect(validPoint("36.91" as unknown as number, "127.51" as unknown as number)).toEqual({
      lat: 36.91,
      lng: 127.51,
    });
    expect(validPoint(null, 127.51)).toBeNull();
    expect(validPoint(undefined, undefined)).toBeNull();
    expect(validPoint(Number.NaN, 127.51)).toBeNull();
    expect(validPoint(0, 0)).toBeNull();
    expect(validPoint(999, 127.51)).toBeNull();
  });

  it("검색어는 주소 → 시군구+법정동+지번 순으로 만든다", () => {
    expect(mapQueryOf({ address: "충청북도 진천군 덕산읍 용몽리 379번지" })).toBe(
      "충청북도 진천군 덕산읍 용몽리 379번지",
    );
    expect(mapQueryOf({ sigunguName: "진천군", legalDongName: "용몽리", jibun: "379" })).toBe("진천군 용몽리 379");
    expect(mapQueryOf({})).toBe("");
  });

  it("카카오맵 검색 링크를 만든다", () => {
    const url = kakaoMapSearchUrl("진천군 용몽리 379");
    expect(url.startsWith("https://map.kakao.com/link/search/")).toBe(true);
    expect(url).toContain(encodeURIComponent("진천군 용몽리 379"));
    expect(kakaoMapSearchUrl("  진천군 용몽리 379  ")).toBe(url);
  });

  it("카카오맵 지점 링크는 이름의 쉼표를 지우고 좌표를 반올림한다", () => {
    const url = kakaoMapPointUrl({ lat: 36.9104351234, lng: 127.5167991234 }, "성석 카페, 온달");
    expect(url).toBe(
      `https://map.kakao.com/link/map/${encodeURIComponent("성석 카페 온달")},36.910435,127.516799`,
    );
    expect(kakaoMapPointUrl({ lat: 36.910435, lng: 127.516799 })).toBe(
      "https://map.kakao.com/link/map/36.910435,127.516799",
    );
  });

  it("카카오맵 로드뷰 링크를 만든다", () => {
    expect(kakaoRoadviewUrl({ lat: 36.910435, lng: 127.516799 })).toBe(
      "https://map.kakao.com/link/roadview/36.910435,127.516799",
    );
  });

  it("좌표가 있는 가장 가까운 인접 필지를 고른다", () => {
    const picked = nearestParcelWithPoint([
      parcel({ jibun: "106-2", distanceM: 12.5 }),
      parcel({ jibun: "106-3", distanceM: 0 }),
      parcel({ jibun: "106-4", distanceM: 1, lat: null, lng: null }),
    ]);
    expect(picked?.parcel.jibun).toBe("106-3");
    expect(picked?.point).toEqual({ lat: 36.910435, lng: 127.516799 });
    expect(nearestParcelWithPoint([])).toBeNull();
    expect(nearestParcelWithPoint(undefined)).toBeNull();
  });
});

describe("후보 지도 링크", () => {
  it("건물 좌표가 없으면 주소로 검색하고, 로드뷰는 가장 가까운 인접 필지 좌표를 쓴다", () => {
    const links = candidateMapLinks(candidate());
    expect(links.query).toBe("충청북도 진천군 덕산읍 용몽리 379번지");
    expect(links.mapUrl).toBe(kakaoMapSearchUrl("충청북도 진천군 덕산읍 용몽리 379번지"));
    expect(links.roadviewSource).toBe("nearestFarmland");
    expect(links.roadviewUrl).toBe(kakaoRoadviewUrl({ lat: 36.910435, lng: 127.516799 }));
  });

  it("후보 좌표가 있으면 그 지점으로 지도·로드뷰를 연다", () => {
    const links = candidateMapLinks(
      candidate({ lat: 36.9, lng: 127.5 }),
      { name: "천씨씨커피 진천덕산점" },
    );
    expect(links.mapUrl).toBe(
      `https://map.kakao.com/link/map/${encodeURIComponent("천씨씨커피 진천덕산점")},36.9,127.5`,
    );
    expect(links.roadviewSource).toBe("candidate");
    expect(links.roadviewUrl).toBe("https://map.kakao.com/link/roadview/36.9,127.5");
  });

  it("로드뷰 기준 지점을 ‘후보 지점 좌표’와 ‘최근접 인접 필지 좌표’로 구분해 적는다", () => {
    const own = candidateMapLinks(candidate({ lat: 36.9, lng: 127.5, coordSource: "kakao", coordPrecision: "place" }));
    expect(own.roadviewBasis).toBe("후보 지점 좌표 (카카오 장소 검색)");
    expect(own.mapBasis).toBe("후보 지점 좌표 (카카오 장소 검색)");
    expect(own.roadviewParcel).toBeNull();

    const addressOnly = candidateMapLinks(
      candidate({ lat: 36.9, lng: 127.5, coordSource: "kakao", coordPrecision: "address" }),
    );
    expect(addressOnly.roadviewBasis).toBe("후보 지점 좌표 (카카오 주소 검색)");

    const nearest = candidateMapLinks(candidate());
    expect(nearest.roadviewSource).toBe("nearestFarmland");
    expect(nearest.roadviewBasis).toBe("최근접 인접 필지 좌표 (용몽리 106-3 · 0m)");
    expect(nearest.roadviewParcel).toEqual({ legalDongName: "용몽리", jibun: "106-3", distanceM: 0 });
    expect(nearest.mapBasis).toBe("주소 검색");
  });

  it("좌표도 필지도 없으면 로드뷰 링크를 만들지 않는다", () => {
    const links = candidateMapLinks(candidate({ farmlands: [] }));
    expect(links.roadviewUrl).toBeNull();
    expect(links.roadviewSource).toBeNull();
    expect(links.mapUrl).toBe(kakaoMapSearchUrl("충청북도 진천군 덕산읍 용몽리 379번지"));
  });

  it("인접 필지 링크는 좌표가 있으면 지도+로드뷰, 없으면 주소 검색", () => {
    const withPoint = parcelMapLinks(parcel(), { sigunguName: "진천군" });
    expect(withPoint.mapUrl).toBe(kakaoMapPointUrl({ lat: 36.910435, lng: 127.516799 }, "106-2"));
    expect(withPoint.roadviewUrl).toBe(kakaoRoadviewUrl({ lat: 36.910435, lng: 127.516799 }));

    const withoutPoint = parcelMapLinks(parcel({ lat: null, lng: null }), { sigunguName: "진천군" });
    expect(withoutPoint.mapUrl).toBe(kakaoMapSearchUrl("진천군 용몽리 106-2"));
    expect(withoutPoint.roadviewUrl).toBeNull();
  });
});
