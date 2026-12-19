import { describe, expect, it } from "vitest";
import {
  REGION_CONTACT_DISCLAIMER,
  agencyOfficeNameOf,
  regionContactLine,
  regionContactNote,
  regionContactOf,
} from "../region-contacts";
import { buildComplaintDraft, buildFieldReport } from "../field-report";
import type { Candidate } from "../types";

function candidate(overrides: Partial<Candidate> = {}): Candidate {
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
    floorCount: 0,
    platAreaPyeong: 63.7,
    poi: {
      status: "verified",
      matchedCount: 1,
      respondedCount: 1,
      primaryName: "천씨씨커피 진천덕산점",
      primaryCategory: "음식점 > 카페 > 커피전문점",
      primaryCategoryGroupCode: "CE7",
      providers: [],
      checkedAt: "2026-12-01T00:00:00.000Z",
    },
    farmlands: [],
    farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
    landSource: "farmmap",
    score: { score: 61, grade: "high", factors: [] },
    sourceStatus: "verified",
    landStatus: "verified",
    firstSeenAt: "2026-12-01T00:00:00.000Z",
    lastSeenAt: "2026-12-01T00:00:00.000Z",
    seenCount: 1,
    lastRunId: "run-1",
    ...overrides,
  };
}

describe("시군구 담당 부서·대표전화", () => {
  it("기본 지역(진천군·음성군)은 부서명과 전화번호가 채워진다", () => {
    const jincheon = regionContactOf("진천군");
    expect(jincheon.matched).toBe(true);
    expect(jincheon.agency).toBe("진천군청");
    expect(jincheon.department).toBe("농업정책과");
    expect(jincheon.departmentPhone).toBe("043-539-3500");
    expect(jincheon.phone).toBe("043-539-3114");
    expect(regionContactLine(jincheon)).toBe("진천군청 농업정책과 (043-539-3500)");

    const eumseong = regionContactOf("음성군");
    expect(eumseong.department).toBe("농정과");
    expect(regionContactLine(eumseong)).toBe("음성군청 농정과 (043-871-3114)");
    expect(regionContactNote(eumseong)).toContain("농지전용");
  });

  it("등록되지 않은 시군구는 번호를 지어내지 않고 폴백 문구를 준다", () => {
    const unknown = regionContactOf("아무군");
    expect(unknown.matched).toBe(false);
    expect(unknown.phone).toBeNull();
    expect(unknown.department).toBeNull();
    expect(regionContactLine(unknown)).toBe("아무군청 대표전화 · 농지 담당 부서 문의");
    expect(regionContactNote(unknown)).toContain("부서별 전화번호");

    const empty = regionContactOf("");
    expect(empty.matched).toBe(false);
    expect(regionContactLine(empty)).toBe("관할 시군구청 대표전화 · 농지 담당 부서 문의");
  });

  it("'진천'처럼 접미사가 빠진 표기·공백·특례시 표기도 같은 곳으로 찾는다", () => {
    expect(regionContactOf("진천").agency).toBe("진천군청");
    expect(regionContactOf("  음성군  ").agency).toBe("음성군청");
    expect(regionContactOf("화성특례시").agency).toBe("화성시청");
    expect(regionContactOf("서울시").phone).toBe("02-120");
  });

  it("서울 자치구는 120다산콜센터로 안내한다", () => {
    const gangnam = regionContactOf("강남구");
    expect(gangnam.matched).toBe(true);
    expect(gangnam.phone).toBe("02-120");
    expect(regionContactLine(gangnam)).toBe("강남구청 (02-120)");
    expect(regionContactNote(gangnam)).toContain("120");
    for (const gu of ["종로구", "마포구", "송파구", "노원구"]) {
      expect(regionContactOf(gu).phone).toBe("02-120");
    }
  });

  it("충북·수도권 주요 시군구는 대표전화가 모두 채워져 있다", () => {
    const names = [
      "청주시",
      "충주시",
      "제천시",
      "보은군",
      "옥천군",
      "영동군",
      "증평군",
      "괴산군",
      "단양군",
      "서울특별시",
      "인천광역시",
      "수원시",
      "성남시",
      "고양시",
      "용인시",
      "부천시",
      "안산시",
      "안양시",
      "화성시",
      "남양주시",
      "평택시",
      "오산시",
      "파주시",
      "김포시",
    ];
    for (const name of names) {
      const contact = regionContactOf(name);
      expect(contact.matched, name).toBe(true);
      expect(contact.phone, name).toMatch(/^(0\d{1,2}-\d{2,4}(-\d{4})?|1[5-9]\d{2}-\d{4})$/);
      // 수신처 한 줄은 부서 직통번호가 있으면 그 번호를 쓴다(없으면 대표전화)
      const call = contact.departmentPhone ?? contact.phone;
      expect(regionContactLine(contact), name).toContain(call ?? "");
    }
  });

  it("청사 이름은 시군구명에 청을 붙여 만든다", () => {
    expect(agencyOfficeNameOf("진천군")).toBe("진천군청");
    expect(agencyOfficeNameOf("서울특별시")).toBe("서울특별시청");
    expect(agencyOfficeNameOf("진천군청")).toBe("진천군청");
    expect(agencyOfficeNameOf("")).toBe("관할 시군구청");
    expect(REGION_CONTACT_DISCLAIMER).toContain("통화 전");
  });
});

describe("민원 초안의 수신처", () => {
  it("초안·리포트에 담당 부서와 전화번호, 안내 문구가 들어간다", () => {
    const draft = buildComplaintDraft(candidate());
    expect(draft.agency).toBe("진천군청 농업정책과 (043-539-3500)");
    expect(draft.contact.matched).toBe(true);
    expect(draft.body).toContain("- 담당 부서: 진천군청 농업정책과 (043-539-3500) — 농지 담당");
    expect(draft.body).toContain("- 연락 안내: ");
    expect(draft.body).toContain("043-539-3114");

    const report = buildFieldReport(candidate(), { generatedAt: "2026-12-05T02:10:00.000Z" });
    expect(report.markdown).toContain("- 수신: 진천군청 농업정책과 (043-539-3500)");
    expect(report.markdown).toContain(REGION_CONTACT_DISCLAIMER);
  });

  it("등록되지 않은 시군구는 초안에 폴백 수신처를 쓴다", () => {
    const draft = buildComplaintDraft(candidate({ sigunguName: "아무군" }));
    expect(draft.agency).toBe("아무군청 대표전화 · 농지 담당 부서 문의");
    expect(draft.body).not.toContain("— 농지 담당");
  });
});

describe("인접 지역(충북·경기 동남부) 연락처", () => {
  it("증평군은 농업유통과 농정기획팀 직통번호를 쓴다", () => {
    const jeungpyeong = regionContactOf("증평군");
    expect(jeungpyeong.matched).toBe(true);
    expect(jeungpyeong.agency).toBe("증평군청");
    expect(jeungpyeong.department).toBe("농업유통과 농정기획팀");
    expect(jeungpyeong.departmentPhone).toBe("043-835-3712");
    expect(regionContactLine(jeungpyeong)).toBe("증평군청 농업유통과 농정기획팀 (043-835-3712)");
    expect(regionContactNote(jeungpyeong)).toContain("043-835-3114");
    expect(regionContactOf("증평").departmentPhone).toBe("043-835-3712");
  });

  it("괴산군은 신속민원과 인허가팀(농지전용)으로 연결한다", () => {
    const goesan = regionContactOf("괴산군");
    expect(goesan.matched).toBe(true);
    expect(goesan.department).toBe("신속민원과 인허가팀");
    expect(goesan.departmentPhone).toBe("043-830-3742");
    expect(regionContactLine(goesan)).toBe("괴산군청 신속민원과 인허가팀 (043-830-3742)");
    expect(regionContactNote(goesan)).toContain("043-830-3744");
    expect(regionContactOf("괴산").departmentPhone).toBe("043-830-3742");
  });

  it("청주시는 농업정책과 농지관리팀 직통번호를 쓴다", () => {
    const cheongju = regionContactOf("청주시");
    expect(cheongju.department).toBe("농업정책과 농지관리팀");
    expect(cheongju.departmentPhone).toBe("043-201-2141");
    expect(cheongju.phone).toBe("043-201-0001");
    expect(regionContactLine(cheongju)).toBe("청주시청 농업정책과 농지관리팀 (043-201-2141)");
    expect(regionContactNote(cheongju)).toContain("043-201-2142");
  });

  it("이천시는 허가과 농지전용허가 번호로 연결한다", () => {
    const icheon = regionContactOf("이천시");
    expect(icheon.matched).toBe(true);
    expect(icheon.agency).toBe("이천시청");
    expect(icheon.department).toBe("허가과");
    expect(icheon.departmentPhone).toBe("031-644-2482");
    expect(icheon.phone).toBe("031-644-2000");
    expect(regionContactLine(icheon)).toBe("이천시청 허가과 (031-644-2482)");
    expect(regionContactNote(icheon)).toContain("031-644-2653");
    expect(regionContactOf("이천").departmentPhone).toBe("031-644-2482");
  });

  it("안성시는 농업정책과 농지관리팀 직통번호를 쓴다", () => {
    const anseong = regionContactOf("안성시");
    expect(anseong.matched).toBe(true);
    expect(anseong.department).toBe("농업정책과 농지관리팀");
    expect(anseong.departmentPhone).toBe("031-678-2531");
    expect(anseong.phone).toBe("031-678-2114");
    expect(regionContactLine(anseong)).toBe("안성시청 농업정책과 농지관리팀 (031-678-2531)");
    expect(regionContactNote(anseong)).toContain("031-678-2532");
  });

  it("보강한 지역은 민원 초안 수신처도 실제 부서·번호로 채운다", () => {
    const draft = buildComplaintDraft(candidate({ sigunguName: "이천시" }));
    expect(draft.agency).toBe("이천시청 허가과 (031-644-2482)");
    expect(draft.body).toContain("031-644-2482");
    const goesan = buildComplaintDraft(candidate({ sigunguName: "괴산군" }));
    expect(goesan.agency).toBe("괴산군청 신속민원과 인허가팀 (043-830-3742)");
  });

  it("확인하지 못한 지역(여주시)은 번호를 지어내지 않고 폴백으로 남긴다", () => {
    const yeoju = regionContactOf("여주시");
    expect(yeoju.matched).toBe(false);
    expect(yeoju.phone).toBeNull();
    expect(regionContactLine(yeoju)).toBe("여주시청 대표전화 · 농지 담당 부서 문의");
  });

  it("평택시는 건축허가과 농지전용팀 직통번호를 쓴다", () => {
    const pyeongtaek = regionContactOf("평택시");
    expect(pyeongtaek.matched).toBe(true);
    expect(pyeongtaek.agency).toBe("평택시청");
    expect(pyeongtaek.department).toBe("건축허가과 농지전용팀");
    expect(pyeongtaek.departmentPhone).toBe("031-8024-4191");
    expect(pyeongtaek.phone).toBe("031-8024-5000");
    expect(regionContactLine(pyeongtaek)).toBe("평택시청 건축허가과 농지전용팀 (031-8024-4191)");
    expect(regionContactNote(pyeongtaek)).toContain("031-8024-4190");
    expect(regionContactNote(pyeongtaek)).toContain("031-8024-4192");
    expect(regionContactOf("평택").departmentPhone).toBe("031-8024-4191");
  });

  it("오산시는 도시농업과 농업정책팀(농지 사후관리)으로 연결한다", () => {
    const osan = regionContactOf("오산시");
    expect(osan.matched).toBe(true);
    expect(osan.agency).toBe("오산시청");
    expect(osan.department).toBe("도시농업과 농업정책팀");
    expect(osan.departmentPhone).toBe("031-8036-7623");
    expect(osan.phone).toBe("031-8036-8036");
    expect(regionContactLine(osan)).toBe("오산시청 도시농업과 농업정책팀 (031-8036-7623)");
    expect(regionContactNote(osan)).toContain("031-8036-7622");
    expect(regionContactNote(osan)).toContain("031-8036-7626");
    expect(regionContactNote(osan)).toContain("365일 24시간");
    expect(regionContactOf("오산").departmentPhone).toBe("031-8036-7623");
  });

  it("평택·오산 후보는 민원 초안 수신처도 실제 부서·번호로 채운다", () => {
    const pyeongtaek = buildComplaintDraft(candidate({ sigunguName: "평택시" }));
    expect(pyeongtaek.agency).toBe("평택시청 건축허가과 농지전용팀 (031-8024-4191)");
    expect(pyeongtaek.body).toContain("031-8024-4191");

    const osan = buildComplaintDraft(candidate({ sigunguName: "오산시" }));
    expect(osan.agency).toBe("오산시청 도시농업과 농업정책팀 (031-8036-7623)");
    expect(osan.body).toContain("031-8036-7623");
  });
});

describe("인접 지역(충북 북부·경기 남부) 연락처", () => {
  it("충주시는 허가민원과 농지관리팀 직통번호를 쓴다", () => {
    const chungju = regionContactOf("충주시");
    expect(chungju.matched).toBe(true);
    expect(chungju.agency).toBe("충주시청");
    expect(chungju.department).toBe("허가민원과 농지관리팀");
    expect(chungju.departmentPhone).toBe("043-850-1740");
    expect(chungju.phone).toBe("043-120");
    expect(regionContactLine(chungju)).toBe("충주시청 허가민원과 농지관리팀 (043-850-1740)");
    expect(regionContactNote(chungju)).toContain("043-850-1741");
    expect(regionContactNote(chungju)).toContain("043-850-1743");
    expect(regionContactOf("충주").departmentPhone).toBe("043-850-1740");
  });

  it("제천시는 신속허가과 농지관리팀으로 연결한다", () => {
    const jecheon = regionContactOf("제천시");
    expect(jecheon.matched).toBe(true);
    expect(jecheon.department).toBe("신속허가과 농지관리팀");
    expect(jecheon.departmentPhone).toBe("043-641-6811");
    expect(jecheon.phone).toBe("043-641-5114");
    expect(regionContactLine(jecheon)).toBe("제천시청 신속허가과 농지관리팀 (043-641-6811)");
    expect(regionContactNote(jecheon)).toContain("043-641-6812");
    expect(regionContactNote(jecheon)).toContain("043-641-6814");
  });

  it("단양군은 농업축산과 농업정책팀(농지)으로 연결한다", () => {
    const danyang = regionContactOf("단양군");
    expect(danyang.matched).toBe(true);
    expect(danyang.department).toBe("농업축산과 농업정책팀");
    expect(danyang.departmentPhone).toBe("043-420-2701");
    expect(regionContactLine(danyang)).toBe("단양군청 농업축산과 농업정책팀 (043-420-2701)");
    expect(regionContactNote(danyang)).toContain("043-420-2704");
    expect(regionContactNote(danyang)).toContain("043-420-2705");
  });

  it("경기 광주·양평·가평은 새로 등록해 농지 담당 팀 직통번호를 쓴다", () => {
    const gj = regionContactOf("광주시");
    expect(gj.matched).toBe(true);
    expect(gj.agency).toBe("광주시청");
    expect(gj.department).toBe("도시개발과 농지관리팀");
    expect(gj.departmentPhone).toBe("031-760-2630");
    expect(gj.phone).toBe("031-760-2000");
    expect(regionContactLine(gj)).toBe("광주시청 도시개발과 농지관리팀 (031-760-2630)");
    expect(regionContactNote(gj)).toContain("031-760-4712");

    const yp = regionContactOf("양평군");
    expect(yp.matched).toBe(true);
    expect(yp.department).toBe("허가과 허가1팀");
    expect(yp.departmentPhone).toBe("031-770-2601");
    expect(regionContactLine(yp)).toBe("양평군청 허가과 허가1팀 (031-770-2601)");
    expect(regionContactNote(yp)).toContain("031-770-3417");
    expect(regionContactOf("양평").phone).toBe("031-770-2114");

    const gp = regionContactOf("가평군");
    expect(gp.matched).toBe(true);
    expect(gp.department).toBe("허가과 농지허가팀");
    expect(gp.departmentPhone).toBe("031-580-4776");
    expect(regionContactLine(gp)).toBe("가평군청 허가과 농지허가팀 (031-580-4776)");
    expect(regionContactNote(gp)).toContain("031-580-4777");
    expect(regionContactOf("가평").departmentPhone).toBe("031-580-4776");
  });

  it("충북 북부·경기 남부 후보는 민원 초안 수신처도 실제 부서·번호로 채운다", () => {
    const chungju = buildComplaintDraft(candidate({ sigunguName: "충주시" }));
    expect(chungju.agency).toBe("충주시청 허가민원과 농지관리팀 (043-850-1740)");
    expect(chungju.body).toContain("043-850-1740");

    const gapyeong = buildComplaintDraft(candidate({ sigunguName: "가평군" }));
    expect(gapyeong.agency).toBe("가평군청 허가과 농지허가팀 (031-580-4776)");

    const report = buildFieldReport(candidate({ sigunguName: "양평군" }), {
      generatedAt: "2026-12-17T02:10:00.000Z",
    });
    expect(report.markdown).toContain("- 수신: 양평군청 허가과 허가1팀 (031-770-2601)");
  });
});

describe("인접 지역(세종·대전·충남) 연락처", () => {
  it("세종·대전은 공식 민원콜센터 번호로 연결한다", () => {
    const sejong = regionContactOf("세종특별자치시");
    expect(sejong.matched).toBe(true);
    expect(sejong.agency).toBe("세종특별자치시청");
    expect(sejong.department).toBe("농업정책과");
    expect(sejong.phone).toBe("044-120");
    expect(regionContactLine(sejong)).toBe("세종특별자치시청 농업정책과 (044-120)");
    expect(regionContactNote(sejong)).toContain("농지관리팀");

    const daejeon = regionContactOf("대전광역시");
    expect(daejeon.matched).toBe(true);
    expect(daejeon.phone).toBe("042-120");
    expect(regionContactLine(daejeon)).toBe("대전광역시청 (042-120)");
    expect(regionContactNote(daejeon)).toContain("자치구");
  });

  it("천안·아산은 농지전용 담당 팀 직통번호를 쓴다", () => {
    const cheonan = regionContactOf("천안시");
    expect(cheonan.matched).toBe(true);
    expect(cheonan.department).toBe("허가과 농지전용팀");
    expect(cheonan.departmentPhone).toBe("041-521-2163");
    expect(regionContactLine(cheonan)).toBe("천안시청 허가과 농지전용팀 (041-521-2163)");

    const asan = regionContactOf("아산시");
    expect(asan.matched).toBe(true);
    expect(asan.departmentPhone).toBe("041-540-2372");
    expect(regionContactLine(asan)).toBe("아산시청 허가과 농지전용팀 (041-540-2372)");
    expect(regionContactNote(asan)).toContain("1422-42");
  });

  it("공주는 농업기술센터 농업정책과(농지법 사후관리)로 연결한다", () => {
    const gongju = regionContactOf("공주시");
    expect(gongju.matched).toBe(true);
    expect(gongju.departmentPhone).toBe("041-840-3404");
    expect(gongju.phone).toBe("041-840-3800");
    expect(regionContactLine(gongju)).toBe("공주시청 농업기술센터 농업정책과 (041-840-3404)");
    expect(regionContactNote(gongju)).toContain("041-840-3407");
  });

  it("접미사가 빠진 표기(세종·대전·천안·아산·공주)도 같은 곳으로 찾는다", () => {
    expect(regionContactOf("세종").agency).toBe("세종특별자치시청");
    expect(regionContactOf("세종시").phone).toBe("044-120");
    expect(regionContactOf("대전").phone).toBe("042-120");
    expect(regionContactOf("천안").department).toBe("허가과 농지전용팀");
    expect(regionContactOf("아산").departmentPhone).toBe("041-540-2372");
    expect(regionContactOf("공주").phone).toBe("041-840-3800");
  });

  it("새로 등록한 지역은 민원 초안 수신처도 실제 부서·번호로 채운다", () => {
    const cheonan = buildComplaintDraft(candidate({ sigunguName: "천안시" }));
    expect(cheonan.agency).toBe("천안시청 허가과 농지전용팀 (041-521-2163)");
    expect(cheonan.body).toContain("041-521-2163");

    const sejong = buildComplaintDraft(candidate({ sigunguName: "세종특별자치시" }));
    expect(sejong.agency).toBe("세종특별자치시청 농업정책과 (044-120)");
  });
});

describe("인접 지역(경기 남부·동부 추가) 연락처", () => {
  it("시흥시는 농업기술센터 농업정책과 농지관리팀으로 연결한다", () => {
    const siheung = regionContactOf("시흥시");
    expect(siheung.matched).toBe(true);
    expect(siheung.agency).toBe("시흥시청");
    expect(siheung.department).toBe("농업기술센터 농업정책과 농지관리팀");
    expect(siheung.departmentPhone).toBe("031-310-2312");
    expect(siheung.phone).toBe("031-310-2114");
    expect(regionContactLine(siheung)).toBe("시흥시청 농업기술센터 농업정책과 농지관리팀 (031-310-2312)");
    expect(regionContactNote(siheung)).toContain("031-310-2310");
    expect(regionContactNote(siheung)).toContain("031-310-6199");
    expect(regionContactOf("시흥").departmentPhone).toBe("031-310-2312");
  });

  it("하남시는 식품위생농업과 도시농업팀으로 연결한다", () => {
    const hanam = regionContactOf("하남시");
    expect(hanam.matched).toBe(true);
    expect(hanam.agency).toBe("하남시청");
    expect(hanam.department).toBe("식품위생농업과 도시농업팀");
    expect(hanam.departmentPhone).toBe("031-790-5292");
    expect(hanam.phone).toBe("031-790-6114");
    expect(regionContactLine(hanam)).toBe("하남시청 식품위생농업과 도시농업팀 (031-790-5292)");
    expect(regionContactNote(hanam)).toContain("031-790-5311");
    expect(regionContactNote(hanam)).toContain("031-790-5769");
    expect(regionContactNote(hanam)).toContain("031-790-5189");
    expect(regionContactOf("하남").departmentPhone).toBe("031-790-5292");
  });

  it("의왕시는 도시농업과 농업지원팀으로 연결한다", () => {
    const uiwang = regionContactOf("의왕시");
    expect(uiwang.matched).toBe(true);
    expect(uiwang.agency).toBe("의왕시청");
    expect(uiwang.department).toBe("도시농업과 농업지원팀");
    expect(uiwang.departmentPhone).toBe("031-345-2391");
    expect(uiwang.phone).toBe("031-345-2114");
    expect(regionContactLine(uiwang)).toBe("의왕시청 도시농업과 농업지원팀 (031-345-2391)");
    expect(regionContactNote(uiwang)).toContain("031-345-2392");
    expect(regionContactOf("의왕").departmentPhone).toBe("031-345-2391");
  });

  it("군포시는 민생경제과 도시농업팀으로 연결한다", () => {
    const gunpo = regionContactOf("군포시");
    expect(gunpo.matched).toBe(true);
    expect(gunpo.agency).toBe("군포시청");
    expect(gunpo.department).toBe("민생경제과 도시농업팀");
    expect(gunpo.departmentPhone).toBe("031-390-3678");
    expect(gunpo.phone).toBe("031-392-3000");
    expect(regionContactLine(gunpo)).toBe("군포시청 민생경제과 도시농업팀 (031-390-3678)");
    expect(regionContactNote(gunpo)).toContain("031-390-3675");
    expect(regionContactOf("군포").departmentPhone).toBe("031-390-3678");
  });

  it("추가한 시군구 후보는 민원 초안 수신처도 실제 부서·번호로 채운다", () => {
    expect(buildComplaintDraft(candidate({ sigunguName: "시흥시" })).agency).toBe(
      "시흥시청 농업기술센터 농업정책과 농지관리팀 (031-310-2312)",
    );
    expect(buildComplaintDraft(candidate({ sigunguName: "하남시" })).agency).toBe(
      "하남시청 식품위생농업과 도시농업팀 (031-790-5292)",
    );
    const report = buildFieldReport(candidate({ sigunguName: "군포시" }), {
      generatedAt: "2026-12-19T02:10:00.000Z",
    });
    expect(report.markdown).toContain("- 수신: 군포시청 민생경제과 도시농업팀 (031-390-3678)");
  });

  it("여주시는 오늘도 누리집이 열리지 않아 폴백을 유지한다", () => {
    expect(regionContactOf("여주시").matched).toBe(false);
  });
});
