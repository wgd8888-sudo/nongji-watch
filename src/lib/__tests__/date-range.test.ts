import { describe, expect, it } from "vitest";
import { addMonths, compactDate, formatISODate, isWithinRange, parseISODate, resolveDateRange } from "../date-range";

describe("조회 기간 계산", () => {
  it("기본 18개월 범위를 계산한다", () => {
    expect(resolveDateRange("2026-11-29", 18)).toEqual({ from: "2025-05-29", to: "2026-11-29" });
  });

  it("말일은 해당 월의 마지막 날로 보정한다", () => {
    expect(resolveDateRange("2026-03-31", 18)).toEqual({ from: "2024-09-30", to: "2026-03-31" });
    expect(resolveDateRange("2026-08-31", 6)).toEqual({ from: "2026-02-28", to: "2026-08-31" });
  });

  it("윤년 2월 29일을 처리한다", () => {
    expect(resolveDateRange("2024-02-29", 12)).toEqual({ from: "2023-02-28", to: "2024-02-29" });
  });

  it("연 단위 이동도 월 계산으로 처리한다", () => {
    expect(formatISODate(addMonths(parseISODate("2025-01-15"), 24))).toBe("2027-01-15");
  });

  it("기간 포함 여부를 경계값까지 확인한다", () => {
    const range = resolveDateRange("2026-11-29", 18);
    expect(isWithinRange("2025-05-29", range)).toBe(true);
    expect(isWithinRange("2025-05-28", range)).toBe(false);
    expect(isWithinRange("2026-11-29", range)).toBe(true);
    expect(isWithinRange("2026-11-30", range)).toBe(false);
  });

  it("공공데이터포털용 YYYYMMDD로 변환한다", () => {
    expect(compactDate("2025-05-29")).toBe("20250529");
  });

  it("잘못된 날짜 형식은 예외를 던진다", () => {
    expect(() => parseISODate("2026/11/29")).toThrow();
    expect(() => parseISODate("2026-13-01")).not.toThrow();
  });
});
