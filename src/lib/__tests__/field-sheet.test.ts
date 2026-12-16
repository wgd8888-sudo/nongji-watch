import { describe, expect, it } from "vitest";
import {
  FIELD_SHEET_CHECK_BOXES,
  FIELD_SHEET_MAX_ROWS_PER_PAGE,
  FIELD_SHEET_ROWS_PER_PAGE,
  FIELD_SHEET_TOWN_PREVIEW,
  fieldSheetPageLabelOf,
  fieldSheetPagesOf,
  fieldSheetRowOf,
  fieldSheetRowsOf,
  fieldSheetSummaryText,
  fieldSheetTownCountsOf,
  fieldSheetTownGroupLabelOf,
  fieldSheetTownGroupTextOf,
  fieldSheetTownGroupsOf,
  fieldSheetTownSummaryText,
  normalizeRowsPerPage,
  sheetPlaceTextOf,
  sheetVisitTextOf,
} from "../field-sheet";
import type { FieldNote, FieldNotes } from "../field-notes";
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
    buildingName: "천씨씨커피 진천덕산점",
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
      primaryName: "천씨씨커피 진천덕산점",
      primaryCategory: "음식점 > 카페 > 커피전문점",
      primaryCategoryGroupCode: "CE7",
      providers: [],
      respondedCount: 1,
      checkedAt: "2026-12-01T00:00:00.000Z",
    },
    lat: 36.9104,
    lng: 127.5168,
    coordSource: "kakao",
    coordPrecision: "address",
    farmlands: [
      parcel(),
      parcel({ pnu: "4375025330101070001", jibun: "107", jimok: "답", areaM2: 1890, distanceM: 0.2 }),
    ],
    landSource: "farmmap",
    farmlandStats: { total: 2, jeon: 1, dap: 1, gwa: 0, areaM2: 4007.4, nearestM: 0 },
    score: {
      score: 61,
      grade: "high",
      factors: [],
      version: 1,
    },
    sourceStatus: "verified",
    landStatus: "verified",
    firstSeenAt: "2025-08-02T00:00:00.000Z",
    lastSeenAt: "2025-12-01T00:00:00.000Z",
    seenCount: 1,
    lastRunId: "run-1",
    ...overrides,
  };
}

function note(overrides: Partial<FieldNote> = {}): FieldNote {
  return {
    checkedKeys: [],
    visitDate: null,
    parkingCount: null,
    memo: null,
    photos: [],
    updatedAt: "2026-12-14T02:00:00.000Z",
    ...overrides,
  };
}

describe("field-sheet 점검표 줄", () => {
  it("상호·지번·점수·차량유입·인접 정황·좌표·방문 여부를 한 줄에 담는다", () => {
    const row = fieldSheetRowOf(candidate(), note({ visitDate: "2026-12-04", checkedKeys: ["a", "b"] }), 1);
    expect(row.no).toBe(1);
    expect(row.name).toBe("천씨씨커피 진천덕산점");
    expect(row.hasName).toBe(true);
    expect(row.nameSource).toBe("permit");
    expect(row.placeText).toBe("진천군 덕산읍 용몽리 379");
    expect(row.score).toBe(61);
    expect(row.gradeLabel).toBe("우선 확인");
    expect(row.vehicleTier).toBe("high");
    expect(row.vehicleText).toContain("높음");
    expect(row.adjacentText).toBe("경계 맞닿음 · 전 1곳 · 대규모 2곳");
    expect(row.adjacentDetail).toContain("필지 2곳");
    expect(row.coordText).toBe("36.9104, 127.5168 (카카오 주소 검색)");
    expect(row.visitText).toBe("방문 12-04 · 체크 2/17");
    expect(row.visited).toBe(true);
    expect(row.checkedOnly).toBe(false);
    expect(row.emphasisKeys).toContain("boundary-expand");
  });

  it("방문 기록이 없으면 지어내지 않고 '미방문'으로 둔다", () => {
    const row = fieldSheetRowOf(candidate(), undefined, 7);
    expect(row.no).toBe(7);
    expect(row.visitText).toBe("미방문");
    expect(row.visited).toBe(false);
    expect(row.checkedOnly).toBe(false);
    expect(row.memo).toBeNull();
  });

  it("체크만 한 기록은 '체크 N/17'로 구분한다", () => {
    const row = fieldSheetRowOf(candidate(), note({ checkedKeys: ["fill-traces"] }), 3);
    expect(row.visitText).toBe("체크 1/17");
    expect(row.visited).toBe(false);
    expect(row.checkedOnly).toBe(true);
  });

  it("사진 장수와 메모를 함께 담는다", () => {
    const text = sheetVisitTextOf(
      note({
        visitDate: "2026-12-05",
        checkedKeys: ["a"],
        photos: [
          { id: "p1", name: "a.jpg", dataUrl: "data:image/jpeg;base64,AAA" },
          { id: "p2", name: "b.jpg", dataUrl: "data:image/jpeg;base64,BBB" },
        ],
      }),
    );
    expect(text).toBe("방문 12-05 · 체크 1/17 · 사진 2장");
  });

  it("좌표·인접 필지가 없는 후보는 값을 지어내지 않는다", () => {
    const row = fieldSheetRowOf(
      candidate({
        lat: null,
        lng: null,
        farmlands: [],
        farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
        landStatus: "unconfigured",
      }),
      undefined,
      2,
    );
    expect(row.coordText).toBeNull();
    expect(row.adjacentText).toBeNull();
    expect(row.adjacentDetail).toBeNull();
    expect(row.emphasisKeys).toEqual([]);
  });

  it("목록 순서대로 번호를 매기고 현장 기록을 ID로 찾아 붙인다", () => {
    const first = candidate({ id: "A" });
    const second = candidate({ id: "B" });
    const notes: FieldNotes = { B: note({ visitDate: "2026-12-01" }) };
    const rows = fieldSheetRowsOf([first, second], notes);
    expect(rows.map((row) => row.no)).toEqual([1, 2]);
    expect(rows.map((row) => row.id)).toEqual(["A", "B"]);
    expect(rows[0].visitText).toBe("미방문");
    expect(rows[1].visited).toBe(true);
  });

  it("주소에서 지번 줄을 만들 수 없으면 주소를 쓴다", () => {
    expect(
      sheetPlaceTextOf({
        sigunguName: "",
        sigunguCode: "",
        legalDongName: "",
        legalDongCode: "",
        jibun: "",
        address: "충북 진천군 덕산읍 용몽리 379",
      }),
    ).toBe("충북 진천군 덕산읍 용몽리 379");
  });

  it("간략 체크 칸은 체크리스트 항목 key 6개를 쓴다", () => {
    expect(FIELD_SHEET_CHECK_BOXES.map((box) => box.key)).toEqual([
      "fill-traces",
      "paving",
      "parking",
      "access-road",
      "stockpile",
      "photo-parcel",
    ]);
    expect(FIELD_SHEET_CHECK_BOXES.map((box) => box.label)).toEqual(["성토", "포장", "주차", "출입로", "야적", "사진"]);
  });
});

describe("field-sheet 페이지 나눔", () => {
  const rows = fieldSheetRowsOf(
    Array.from({ length: 73 }, (_, index) => candidate({ id: `C${index + 1}` })),
    {},
  );

  it("A4 한 장에 14건씩 나누고 후보를 빠뜨리거나 겹치지 않는다", () => {
    const pages = fieldSheetPagesOf(rows);
    expect(FIELD_SHEET_ROWS_PER_PAGE).toBe(14);
    expect(pages).toHaveLength(6);
    // 첫 장은 읍면 묶음 머리글 한 줄을 쓰므로 13건, 나머지 장은 14건
    expect(pages[0].rows).toHaveLength(13);
    expect(pages[5].rows).toHaveLength(8);
    expect(pages.map((page) => page.total)).toEqual([6, 6, 6, 6, 6, 6]);
    const flattened = pages.flatMap((page) => page.rows.map((row) => row.id));
    expect(flattened).toEqual(rows.map((row) => row.id));
    expect(new Set(flattened).size).toBe(73);
  });

  it("페이지 표기는 '1 / 6쪽' 형식이다", () => {
    const pages = fieldSheetPagesOf(rows);
    expect(fieldSheetPageLabelOf(pages[0])).toBe("1 / 6쪽");
    expect(fieldSheetPageLabelOf(pages[5])).toBe("6 / 6쪽");
  });

  it("페이지당 건수를 바꾸면 장수가 따라 바뀐다", () => {
    expect(fieldSheetPagesOf(rows, 10)).toHaveLength(9);
    expect(fieldSheetPagesOf(rows, 20)[0].rows).toHaveLength(19);
    expect(fieldSheetPagesOf(rows, 1)).toHaveLength(73);
  });

  it("잘못된 페이지당 건수는 기본값으로, 너무 큰 값은 상한으로 자른다", () => {
    expect(normalizeRowsPerPage(0)).toBe(FIELD_SHEET_ROWS_PER_PAGE);
    expect(normalizeRowsPerPage(-3)).toBe(FIELD_SHEET_ROWS_PER_PAGE);
    expect(normalizeRowsPerPage(Number.NaN)).toBe(FIELD_SHEET_ROWS_PER_PAGE);
    expect(normalizeRowsPerPage(2.7)).toBe(2);
    expect(normalizeRowsPerPage(999)).toBe(FIELD_SHEET_MAX_ROWS_PER_PAGE);
  });

  it("후보가 없으면 인쇄할 페이지도 없다", () => {
    expect(fieldSheetPagesOf([])).toEqual([]);
    expect(fieldSheetSummaryText([])).toBe("후보 0건 · 미방문 0건 · 인접 정황 0건");
  });
});

describe("field-sheet 머리말 요약", () => {
  it("후보·미방문·방문·체크만·인접 정황 건수를 센다", () => {
    const notes: FieldNotes = {
      A: note({ visitDate: "2026-12-04" }),
      B: note({ checkedKeys: ["a"] }),
    };
    const calm = candidate({
      id: "C",
      farmlands: [],
      farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
      landStatus: "unconfigured",
    });
    const rows = fieldSheetRowsOf([candidate({ id: "A" }), candidate({ id: "B" }), calm], notes);
    expect(fieldSheetSummaryText(rows)).toBe("후보 3건 · 미방문 2건 · 방문 1건 · 체크만 1건 · 인접 정황 2건");
  });
});

function townCandidate(id: string, sigunguCode: string, sigunguName: string, town: string, legalDong: string) {
  return candidate({
    id,
    sigunguCode,
    sigunguName,
    legalDongCode: `${sigunguCode}25330`,
    legalDongName: legalDong,
    address: `충청북도 ${sigunguName} ${town} ${legalDong} ${id}번지`,
  });
}

describe("field-sheet 읍면 구분", () => {
  it("점검표 줄이 주소에서 읍면을 찾아 담는다", () => {
    const row = fieldSheetRowOf(candidate(), undefined, 1);
    expect(row.townLabel).toBe("덕산읍");
    expect(row.townKey).toBe("43750:덕산읍");
  });

  it("읍면별 후보 수를 목록에 처음 나온 순서로 센다", () => {
    const rows = fieldSheetRowsOf([
      townCandidate("1", "43750", "진천군", "덕산읍", "용몽리"),
      townCandidate("2", "43750", "진천군", "진천읍", "읍내리"),
      townCandidate("3", "43750", "진천군", "덕산읍", "구암리"),
    ]);
    expect(fieldSheetTownCountsOf(rows)).toEqual([
      { key: "43750:덕산읍", label: "덕산읍", count: 2 },
      { key: "43750:진천읍", label: "진천읍", count: 1 },
    ]);
  });

  it("같은 이름의 읍면이 두 시군구에 있으면 시군구를 붙여 구분한다", () => {
    const rows = fieldSheetRowsOf([
      townCandidate("1", "43750", "진천군", "덕산읍", "용몽리"),
      townCandidate("2", "43770", "음성군", "덕산읍", "수회리"),
    ]);
    expect(fieldSheetTownCountsOf(rows).map((town) => town.label)).toEqual(["진천군 덕산읍", "음성군 덕산읍"]);
  });

  it("한 읍면만 있는 목록은 동선 요약을 만들지 않고, 여러 곳이면 건수와 함께 적는다", () => {
    expect(fieldSheetTownSummaryText([])).toBeNull();
    expect(fieldSheetTownSummaryText(fieldSheetRowsOf([candidate({ id: "A" }), candidate({ id: "B" })]))).toBeNull();

    const rows = fieldSheetRowsOf([
      townCandidate("1", "43750", "진천군", "덕산읍", "용몽리"),
      townCandidate("2", "43750", "진천군", "진천읍", "읍내리"),
      townCandidate("3", "43750", "진천군", "진천읍", "성석리"),
      townCandidate("4", "43770", "음성군", "생극면", "신양리"),
    ]);
    expect(fieldSheetTownSummaryText(rows)).toBe("동선 3곳 — 덕산읍 1 · 진천읍 2 · 생극면 1");
  });

  it("읍면이 많으면 여섯 곳까지 적고 나머지는 '외 N곳'으로 접는다", () => {
    const towns = ["덕산읍", "진천읍", "대소읍", "생극면", "음성읍", "금왕읍", "맹동면", "소이면"];
    const rows = fieldSheetRowsOf(
      towns.map((town, index) => townCandidate(`${index + 1}`, "43750", "진천군", town, "용몽리")),
    );
    const text = fieldSheetTownSummaryText(rows) ?? "";
    expect(FIELD_SHEET_TOWN_PREVIEW).toBe(6);
    expect(text.startsWith("동선 8곳 — ")).toBe(true);
    expect(text).toContain("덕산읍 1");
    expect(text.endsWith("외 2곳")).toBe(true);
  });

  it("한 페이지 안에서 읍면이 바뀌는 자리에 묶음 머리글을 둔다", () => {
    const rows = fieldSheetRowsOf([
      townCandidate("1", "43750", "진천군", "덕산읍", "용몽리"),
      townCandidate("2", "43750", "진천군", "덕산읍", "구암리"),
      townCandidate("3", "43750", "진천군", "진천읍", "읍내리"),
      townCandidate("4", "43750", "진천군", "진천읍", "성석리"),
      townCandidate("5", "43750", "진천군", "진천읍", "장관리"),
    ]);
    const [page] = fieldSheetPagesOf(rows);
    const groups = fieldSheetTownGroupsOf(page, rows);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toEqual({ label: "진천군 덕산읍", firstNo: 1, lastNo: 2, count: 2, continued: false });
    expect(groups[1]).toEqual({ label: "진천군 진천읍", firstNo: 3, lastNo: 5, count: 3, continued: false });
    expect(fieldSheetTownGroupTextOf(groups[0])).toBe("진천군 덕산읍 · 1–2번 (2건)");
    expect(fieldSheetTownGroupTextOf(groups[1])).toBe("진천군 진천읍 · 3–5번 (3건)");
  });

  it("페이지 경계에서 이어지는 묶음은 '앞 페이지에서 이어짐'으로 표시하고 줄 수도 이어진다", () => {
    const rows = fieldSheetRowsOf(
      Array.from({ length: 20 }, (_, index) => townCandidate(`${index + 1}`, "43750", "진천군", "진천읍", "읍내리")),
    );
    const pages = fieldSheetPagesOf(rows, 14);
    expect(pages[0].rows).toHaveLength(13);
    const secondGroups = fieldSheetTownGroupsOf(pages[1], rows);
    expect(secondGroups).toHaveLength(1);
    expect(secondGroups[0].continued).toBe(true);
    expect(secondGroups[0].firstNo).toBe(14);
    expect(secondGroups[0].lastNo).toBe(20);
    expect(secondGroups[0].count).toBe(7);
    expect(fieldSheetTownGroupTextOf(secondGroups[0])).toBe("진천군 진천읍 (앞 페이지에서 이어짐) · 14–20번 (7건)");
    expect(fieldSheetTownGroupsOf(pages[0], rows)[0].continued).toBe(false);
  });

  it("한 건짜리 읍면은 묶음 머리글을 두지 않고, 머리글 문구는 범위로 적는다", () => {
    const rows = fieldSheetRowsOf([townCandidate("1", "43750", "진천군", "진천읍", "읍내리")]);
    const page = fieldSheetPagesOf(rows)[0];
    expect(fieldSheetTownGroupsOf(page, rows)).toEqual([]);
    expect(fieldSheetTownGroupTextOf({ label: "진천군 진천읍", firstNo: 3, lastNo: 3, count: 1, continued: false })).toBe(
      "진천군 진천읍 · 3번 (1건)",
    );
    expect(fieldSheetTownGroupsOf({ page: 1, total: 1, rows: [] }, [])).toEqual([]);
  });

  it("읍면이 자주 바뀌는 목록도 머리글 줄을 세어 한 장을 넘치지 않는다", () => {
    const towns = ["진천읍", "덕산읍"];
    const rows = fieldSheetRowsOf(
      Array.from({ length: 20 }, (_, index) =>
        townCandidate(`${index + 1}`, "43750", "진천군", towns[Math.floor(index / 2) % 2], "읍내리"),
      ),
    );
    const pages = fieldSheetPagesOf(rows, 14);
    let headTotal = 0;
    for (const page of pages) {
      const heads = fieldSheetTownGroupsOf(page, rows).length;
      headTotal += heads;
      expect(page.rows.length + heads).toBeLessThanOrEqual(14);
    }
    expect(headTotal).toBeGreaterThan(0);
    expect(pages.flatMap((page) => page.rows.map((row) => row.id))).toEqual(rows.map((row) => row.id));
    expect(new Set(pages.flatMap((page) => page.rows.map((row) => row.id))).size).toBe(20);
  });

  it("읍면을 못 찾은 후보는 '기타'로 묶고 시군구를 붙이지 않는다", () => {
    const bare = candidate({ id: "X", sigunguName: "진천군", legalDongName: "", legalDongCode: "", address: "" });
    const row = fieldSheetRowOf(bare, undefined, 1);
    expect(row.townLabel).toBe("기타");
    expect(fieldSheetTownGroupLabelOf(row)).toBe("기타");
    expect(fieldSheetTownCountsOf([row])).toEqual([{ key: "43750:#unknown", label: "기타", count: 1 }]);
  });

  it("지번 줄에 읍면을 넣고, 법정동 이름이 이미 읍면·동을 담고 있으면 두 번 적지 않는다", () => {
    const rural = fieldSheetRowOf(townCandidate("1", "43750", "진천군", "덕산읍", "용몽리"), undefined, 1);
    expect(rural.placeText).toBe("진천군 덕산읍 용몽리 379");
    const city = fieldSheetRowOf(
      candidate({
        id: "C",
        sigunguName: "서울특별시",
        sigunguCode: "11230",
        legalDongName: "신사동",
        legalDongCode: "1123051000",
        jibun: "123-4",
        address: "서울특별시 관악구 신사동 123-4",
      }),
      undefined,
      2,
    );
    expect(city.placeText).toBe("서울특별시 신사동 123-4");
  });
});
