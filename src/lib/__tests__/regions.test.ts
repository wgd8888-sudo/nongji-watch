import { describe, expect, it } from "vitest";
import { REGIONS, findRegion } from "../config/regions";
import { LEGAL_DONGS, legalDongCode, resolveLegalDongs } from "../config/bjdong";
import { mapPermitRecord } from "../adapters/building-permit";

describe("시군구·법정동 코드", () => {
  it("진천군(43750)·음성군(43770)만 활성 대상으로 둔다", () => {
    const active = REGIONS.filter((r) => r.active);
    expect(active.map((r) => r.code)).toEqual(["43750", "43770"]);
    expect(active.map((r) => r.name)).toEqual(["진천군", "음성군"]);
    expect(findRegion("43750")?.name).toBe("진천군");
    expect(findRegion("43770")?.name).toBe("음성군");
  });

  it("진천군 읍·면 코드가 실제 법정동코드와 일치한다", () => {
    expect(LEGAL_DONGS["43750"]).toEqual([
      { code: "25000", name: "진천읍" },
      { code: "25300", name: "덕산읍" },
      { code: "32000", name: "초평면" },
      { code: "33000", name: "문백면" },
      { code: "34000", name: "백곡면" },
      { code: "35000", name: "이월면" },
      { code: "37000", name: "광혜원면" },
    ]);
  });

  it("음성군 읍·면 코드가 실제 법정동코드와 일치한다", () => {
    expect(LEGAL_DONGS["43770"]).toEqual([
      { code: "25000", name: "음성읍" },
      { code: "25300", name: "금왕읍" },
      { code: "31000", name: "소이면" },
      { code: "32000", name: "원남면" },
      { code: "33000", name: "맹동면" },
      { code: "34000", name: "대소면" },
      { code: "35000", name: "삼성면" },
      { code: "36000", name: "생극면" },
      { code: "37000", name: "감곡면" },
    ]);
  });

  it("bjdongCd는 5자리이고 시군구 안에서 중복되지 않는다", () => {
    for (const dongs of Object.values(LEGAL_DONGS)) {
      const codes = dongs.map((d) => d.code);
      expect(new Set(codes).size).toBe(codes.length);
      for (const code of codes) expect(code).toMatch(/^\d{5}$/);
    }
  });

  it("목록에 없는 시군구는 표준 슬롯으로 추정 조회한다", () => {
    const resolved = resolveLegalDongs("43130");
    expect(resolved.estimated).toBe(true);
    expect(resolved.dongs.length).toBeGreaterThan(0);
    expect(resolved.dongs[0].code).toMatch(/^\d{5}$/);

    expect(resolveLegalDongs("43750")).toEqual({ dongs: LEGAL_DONGS["43750"], estimated: false });
  });

  it("10자리 법정동코드를 만든다", () => {
    expect(legalDongCode("43750", "25300")).toBe("4375025300");
    expect(legalDongCode("43750", "00000")).toBe("4375000000");
    expect(legalDongCode("4375", "25300")).toBeNull();
  });
});

describe("건축인허가 응답 매핑", () => {
  const base = {
    sigunguCd: "43750",
    bjdongCd: "25300",
    platGbCd: "0",
    bun: "0379",
    ji: "0000",
    platPlc: "충청북도 진천군 덕산읍 용몽리 379",
    bldNm: "천씨씨커피 덕산점",
    mainPurpsCdNm: "제2종근린생활시설",
    etcPurps: "휴게음식점",
    pmsGbCdNm: "허가",
    pmsDay: "20250612",
    platArea: "350.5",
    totArea: "198.2",
    archArea: "120.4",
    grndFlrCnt: "2",
    mgmPmsrgstPk: "43750-25300-379",
  };

  it("bjdongCd와 지번으로 10자리 법정동코드·PNU를 채운다", () => {
    const mapped = mapPermitRecord(base);
    expect(mapped).not.toBeNull();
    expect(mapped?.legalDongCode).toBe("4375025300");
    expect(mapped?.sigunguCode).toBe("43750");
    expect(mapped?.legalDongName).toBe("용몽리");
    expect(mapped?.jibun).toBe("379");
    expect(mapped?.pnu).toBe("4375025300103790000");
    expect(mapped?.permitDate).toBe("2025-06-12");
    expect(mapped?.permitType).toBe("허가");
    expect(mapped?.buildingName).toBe("천씨씨커피 덕산점");
    expect(mapped?.platAreaM2).toBe(350.5);
  });

  it("산 지번은 지번 표기와 PNU 산 코드에 반영된다", () => {
    const mapped = mapPermitRecord({
      ...base,
      platGbCd: "1",
      bun: "0160",
      ji: "0026",
      platPlc: "충청북도 진천군 덕산읍 산수리 산160-26",
    });
    expect(mapped?.jibun).toBe("산160-26");
    expect(mapped?.pnu).toBe("4375025300201600026");
  });

  it("지번을 알 수 없으면 null", () => {
    expect(mapPermitRecord({ ...base, bun: "", ji: "", platPlc: "", jibun: "" })).toBeNull();
  });
});
