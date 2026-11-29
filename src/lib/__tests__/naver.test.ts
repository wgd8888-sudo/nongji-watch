import { describe, expect, it } from "vitest";
import { buildNaverRequest, parseNaverCoords } from "../adapters/poi/naver";

const params = new URLSearchParams({ query: "성석 카페", display: "5", start: "1", sort: "random" });

describe("네이버 지역 검색 어댑터", () => {
  it("NAVER API HUB 엔드포인트와 헤더를 사용한다", () => {
    const { url, headers } = buildNaverRequest("hub", "hub-id", "hub-secret", params);
    expect(url.startsWith("https://naverapihub.apigw.ntruss.com/search/v1/local?")).toBe(true);
    expect(url).toContain("format=json");
    expect(headers["X-NCP-APIGW-API-KEY-ID"]).toBe("hub-id");
    expect(headers["X-NCP-APIGW-API-KEY"]).toBe("hub-secret");
    expect(headers["X-Naver-Client-Id"]).toBeUndefined();
  });

  it("기존 개발자센터 엔드포인트도 지원한다", () => {
    const { url, headers } = buildNaverRequest("legacy", "legacy-id", "legacy-secret", params);
    expect(url.startsWith("https://openapi.naver.com/v1/search/local.json?")).toBe(true);
    expect(url).not.toContain("format=json");
    expect(headers["X-Naver-Client-Id"]).toBe("legacy-id");
    expect(headers["X-Naver-Client-Secret"]).toBe("legacy-secret");
    expect(headers["X-NCP-APIGW-API-KEY-ID"]).toBeUndefined();
  });

  it("HUB 좌표는 WGS84 경도/위도로 해석한다", () => {
    expect(parseNaverCoords("hub", "127.4357", "36.8554")).toEqual({ lat: 36.8554, lng: 127.4357 });
    expect(parseNaverCoords("hub", "0", "0")).toBeNull();
  });

  it("기존 API의 TM128 좌표는 위경도로 오인하지 않는다", () => {
    expect(parseNaverCoords("legacy", "321234567", "545678901")).toBeNull();
  });
});
