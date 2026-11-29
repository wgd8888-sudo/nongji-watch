import { describe, expect, it } from "vitest";
import { buildPnu, ensurePnu, isValidPnu, normalizePnu, parseJibun, parsePnu, toSafeId } from "../pnu";

describe("PNU 19자리", () => {
  it("법정동코드·본번·부번으로 생성한다", () => {
    expect(
      buildPnu({ legalDongCode: "4375025000", bonbeon: 412, bubeon: 3 }),
    ).toBe("4375025000104120003");
  });

  it("생성한 PNU를 다시 파싱한다", () => {
    const pnu = buildPnu({ legalDongCode: "4377025000", mountain: true, bonbeon: 12, bubeon: 0 });
    const parsed = parsePnu(pnu);
    expect(parsed).not.toBeNull();
    expect(parsed?.legalDongCode).toBe("4377025000");
    expect(parsed?.sigunguCode).toBe("43770");
    expect(parsed?.isMountain).toBe(true);
    expect(parsed?.jibun).toBe("12");
  });

  it("19자리가 아니면 유효하지 않다", () => {
    expect(isValidPnu("437502500010412000")).toBe(false);
    expect(isValidPnu("4375025000104120003")).toBe(true);
    expect(normalizePnu("437-5025-0001-0412-0003")).toBe("4375025000104120003");
    expect(normalizePnu(null)).toBeNull();
  });

  it("지번 문자열을 본번/부번/산여부로 나눈다", () => {
    expect(parseJibun("412-3")).toEqual({ bonbeon: 412, bubeon: 3, mountain: false });
    expect(parseJibun("산 88")).toEqual({ bonbeon: 88, bubeon: 0, mountain: true });
  });

  it("PNU가 없으면 법정동코드+지번으로 보완한다", () => {
    expect(
      ensurePnu({ pnu: null, legalDongCode: "4375025000", jibun: "57-12" }),
    ).toBe("4375025000100570012");
    expect(ensurePnu({ pnu: "123", legalDongCode: "4375025000", jibun: "0" })).toBeNull();
  });

  it("저장 키로 쓸 수 없는 문자를 치환한다", () => {
    expect(toSafeId("rec-43750/abc def")).toBe("rec-43750-abc-def");
  });
});
