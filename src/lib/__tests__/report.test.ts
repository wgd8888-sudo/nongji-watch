import { describe, expect, it } from "vitest";
import { buildCsv, candidateToRow, CSV_COLUMNS, escapeCsvCell } from "../report/csv";
import { buildMarkdownReport } from "../report/markdown";
import { NO_BUILDING_NAME } from "../constants";
import type { Candidate } from "../types";

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    id: "4375025000104120003",
    pnu: "4375025000104120003",
    sigunguCode: "43750",
    sigunguName: "진천군",
    legalDongCode: "4375025000",
    legalDongName: "성석리",
    jibun: "412-3",
    address: "충청북도 진천군 성석리 412-3",
    buildingName: "성석 카페, \"온달\"",
    mainUseName: "제2종근린생활시설",
    detailUseName: "휴게음식점",
    permitType: "허가",
    permitDate: "2026-01-10",
    platAreaM2: 168.4,
    totalFloorAreaM2: 214.6,
    buildingAreaM2: 92.1,
    floorCount: 2,
    platAreaPyeong: 50.9,
    poi: {
      status: "verified",
      matchedCount: 2,
      respondedCount: 2,
      primaryName: "성석 카페 온달",
      primaryCategory: "카페",
      providers: [
        {
          provider: "kakao",
          status: "verified",
          matchedName: "성석 카페 온달",
          category: "카페",
          address: "충북 진천군 진천읍 성석리 412-3",
          distanceM: 12.4,
          nameSimilarity: 0.98,
          message: "지번 주소 일치",
          checkedAt: "2026-11-29T00:00:00.000Z",
        },
      ],
      checkedAt: "2026-11-29T00:00:00.000Z",
    },
    farmlands: [
      {
        pnu: "4375025000104130001",
        legalDongCode: "4375025000",
        legalDongName: "성석리",
        jibun: "413",
        jimok: "전",
        areaM2: 980.5,
        distanceM: 12.5,
        lat: 36.910435,
        lng: 127.516799,
        sourceStatus: "verified",
      },
    ],
    farmlandStats: { total: 1, jeon: 1, dap: 0, gwa: 0, areaM2: 980.5, nearestM: 12.5 },
    score: {
      score: 78,
      grade: "high",
      factors: [
        { key: "poi", label: "지도 장소 매칭", points: 22, maxPoints: 30, detail: "지도에서 확인된 장소 2곳" },
        { key: "density", label: "대지면적 대비 연면적", points: 21, maxPoints: 25, detail: "1.27배" },
      ],
    },
    sourceStatus: "verified",
    firstSeenAt: "2026-11-01T00:00:00.000Z",
    lastSeenAt: "2026-11-29T00:00:00.000Z",
    seenCount: 3,
    lastRunId: "run-1",
    ...overrides,
  };
}

describe("CSV 내보내기", () => {
  it("쉼표·따옴표·개행을 이스케이프한다", () => {
    expect(escapeCsvCell("성석 카페, 온달")).toBe('"성석 카페, 온달"');
    expect(escapeCsvCell('그는 "카페"라고 했다')).toBe('"그는 ""카페""라고 했다"');
    expect(escapeCsvCell("줄1\n줄2")).toBe('"줄1\n줄2"');
    expect(escapeCsvCell(null)).toBe("");
  });

  it("헤더와 행 수가 일치하고 BOM을 붙인다", () => {
    const csv = buildCsv([candidate(), candidate({ id: "4375025000104130001" })]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.replace("\uFEFF", "").split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0].split(",")).toHaveLength(CSV_COLUMNS.length);
    expect(lines[1]).toContain('"성석 카페, ""온달"""');
  });

  it("BOM을 끌 수 있다", () => {
    expect(buildCsv([], { bom: false })).toBe(CSV_COLUMNS.join(","));
  });

  it("차량유입·정렬근거를 CSV 칸으로 내보낸다", () => {
    const row = candidateToRow(candidate(), 0);
    expect(row).toHaveLength(CSV_COLUMNS.length);
    expect(row[CSV_COLUMNS.indexOf("차량유입")]).toBe("높음");
    expect(row[CSV_COLUMNS.indexOf("차량유입업종")]).toBe("카페·베이커리");
    expect(row[CSV_COLUMNS.indexOf("정렬단계")]).toBe("1단계");
    expect(row[CSV_COLUMNS.indexOf("정렬근거")]).toContain("차량유입 높음");

    const manualRow = candidateToRow(
      candidate({
        buildingName: NO_BUILDING_NAME,
        detailUseName: null,
        mainUseName: "제1종근린생활시설",
        poi: {
          status: "manual_needed",
          matchedCount: 0,
          respondedCount: 1,
          primaryName: null,
          primaryCategory: null,
          providers: [],
          checkedAt: "2026-11-29T00:00:00.000Z",
        },
      }),
      0,
    );
    expect(manualRow[CSV_COLUMNS.indexOf("정렬단계")]).toBe("3단계");
    expect(manualRow[CSV_COLUMNS.indexOf("차량유입")]).toBe("미판정");
  });

  it("상호가 없는 건은 대표상호 칸에 지도 POI 상호를 넣는다", () => {
    const row = candidateToRow(
      candidate({
        buildingName: NO_BUILDING_NAME,
        poi: {
          status: "verified",
          matchedCount: 1,
          respondedCount: 1,
          primaryName: "천씨씨커피 진천덕산점",
          primaryCategory: "카페",
          providers: [],
          checkedAt: "2026-11-29T00:00:00.000Z",
        },
      }),
      0,
    );
    expect(row).toHaveLength(CSV_COLUMNS.length);
    const permitIndex = CSV_COLUMNS.indexOf("상호");
    const displayIndex = CSV_COLUMNS.indexOf("대표상호");
    expect(displayIndex).toBe(permitIndex + 1);
    expect(row[permitIndex]).toBe(NO_BUILDING_NAME);
    expect(row[displayIndex]).toBe("천씨씨커피 진천덕산점");
    expect(row[CSV_COLUMNS.indexOf("지도장소명")]).toBe("천씨씨커피 진천덕산점");
  });

  it("카카오맵·로드뷰·인접 필지 링크를 CSV 칸으로 내보낸다", () => {
    const row = candidateToRow(candidate(), 0);
    expect(row).toHaveLength(CSV_COLUMNS.length);
    expect(row[CSV_COLUMNS.indexOf("카카오맵")]).toBe(
      `https://map.kakao.com/link/search/${encodeURIComponent("충청북도 진천군 성석리 412-3")}`,
    );
    expect(row[CSV_COLUMNS.indexOf("카카오로드뷰")]).toBe(
      "https://map.kakao.com/link/roadview/36.910435,127.516799",
    );
    const detail = row[CSV_COLUMNS.indexOf("인접필지상세")];
    expect(detail).toContain("성석리 413 전 980.5㎡ 거리 12.5m");
    expect(detail).toContain("지도 https://map.kakao.com/link/map/");
    expect(detail).toContain("로드뷰 https://map.kakao.com/link/roadview/");

    const noLand = candidateToRow(candidate({ farmlands: [] }), 0);
    expect(noLand[CSV_COLUMNS.indexOf("카카오로드뷰")]).toBe("");
    expect(noLand[CSV_COLUMNS.indexOf("인접필지상세")]).toBe("");
    // 좌표가 없으면 후보좌표는 빈칸, 로드뷰기준은 빈칸
    expect(row[CSV_COLUMNS.indexOf("후보좌표")]).toBe("");
    expect(row[CSV_COLUMNS.indexOf("로드뷰기준")]).toBe("최근접 인접 필지 좌표 (성석리 413 · 12.5m)");

    const withCoord = candidateToRow(
      candidate({ lat: 36.91, lng: 127.51, coordSource: "kakao", coordPrecision: "place" }),
      0,
    );
    expect(withCoord[CSV_COLUMNS.indexOf("후보좌표")]).toBe("36.91, 127.51");
    expect(withCoord[CSV_COLUMNS.indexOf("로드뷰기준")]).toBe("후보 지점 좌표 (카카오 장소 검색)");
  });
});

describe("Markdown 리포트", () => {
  it("요약·상세·유의사항을 포함한다", () => {
    const md = buildMarkdownReport([candidate()], {
      generatedAt: "2026-11-29T12:00:00.000Z",
      range: { from: "2025-05-29", to: "2026-11-29" },
      options: { baseDate: "2026-11-29", months: 18, radiusM: 30, minPlatAreaM2: 99, maxPlatAreaM2: 661 },
      dataMode: "live",
    });
    expect(md).toContain("# 농지법 위반 포상 대상 후보 리포트");
    expect(md).toContain("| 1 | 우선 확인 | 78 |");
    expect(md).toContain("### 1. 성석 카페");
    expect(md).toContain("4375025000104130001");
    expect(md).toContain("## 유의사항");
    expect(md).not.toContain("⚠️ 일부 또는 전체 데이터가 목업입니다");
  });

  it("층수가 없거나 0이면 `지상 0층`을 적지 않는다", () => {
    const zero = buildMarkdownReport([candidate({ floorCount: 0 })], { dataMode: "live" });
    expect(zero).not.toContain("지상 0층");
    expect(zero).not.toContain("0층");
    expect(zero).toContain("연면적 214.6㎡");

    const twoFloors = buildMarkdownReport([candidate({ floorCount: 2 })], { dataMode: "live" });
    expect(twoFloors).toContain("연면적 214.6㎡ / 지상 2층");
  });

  it("차량 유입과 정렬 기준을 리포트에 적는다", () => {
    const md = buildMarkdownReport([candidate()], { dataMode: "live" });
    expect(md).toContain("정렬: ① 실영업 검증 + 차량유입 높은 업종");
    expect(md).toContain("| 차량 유입 |");
    expect(md).toContain("🚗 차량유입 높음");
    expect(md).toContain("- 차량 유입: 🚗 차량유입 높음 · 카페·베이커리 (정렬 가중 +20)");
    expect(md).toContain("- 정렬 단계: ① 검증 + 차량유입 높음");
  });

  it("적용 필터와 카카오맵·로드뷰 링크를 리포트에 적는다", () => {
    const md = buildMarkdownReport([candidate()], { dataMode: "live", filters: ["🚗 차량유입 높음만"] });
    expect(md).toContain("- 적용 필터: 🚗 차량유입 높음만");
    expect(md).toContain("| 카카오맵 |");
    expect(md).toContain(
      `[지도](https://map.kakao.com/link/search/${encodeURIComponent("충청북도 진천군 성석리 412-3")})`,
    );
    expect(md).toContain("- 카카오맵: [지도](https://map.kakao.com/link/search/");
    expect(md).toContain("(로드뷰 기준: 최근접 인접 필지 좌표 (성석리 413 · 12.5m))");
    expect(md).toContain(
      "| 4375025000104130001 | 성석리 | 413 | 전 | 980.5 | 12.5 | [지도](https://map.kakao.com/link/map/",
    );
    expect(md).toContain("**인접 농지 (1:N · 1필지 · 합계 980.5㎡)**");
  });

  it("후보 자체 좌표와 로드뷰 기준 지점을 구분해 적는다", () => {
    const withoutCoord = buildMarkdownReport([candidate()], { dataMode: "live" });
    expect(withoutCoord).toContain(
      "- 좌표: 저장된 좌표 없음 (지도는 주소 검색, 로드뷰는 최근접 인접 필지 좌표)",
    );
    expect(withoutCoord).toContain("최근접 인접 필지 좌표 (성석리 413 · 12.5m)");

    const withCoord = buildMarkdownReport(
      [candidate({ lat: 36.91, lng: 127.51, coordSource: "kakao", coordPrecision: "place" })],
      { dataMode: "live" },
    );
    expect(withCoord).toContain("- 좌표: 36.91, 127.51 · 카카오 장소 검색");
    expect(withCoord).toContain("(로드뷰 기준: 후보 지점 좌표 (카카오 장소 검색))");
    expect(withCoord).not.toContain("최근접 인접 필지 좌표");
  });

  it("목업 데이터면 경고 문구를 넣는다", () => {
    const md = buildMarkdownReport([candidate()], { dataMode: "mock" });
    expect(md).toContain("목업");
    expect(md).toContain("⚠️");
  });

  it("파이프 문자를 이스케이프한다", () => {
    const md = buildMarkdownReport([candidate({ buildingName: "A|B 카페" })]);
    expect(md).toContain("A\\|B 카페");
  });

  it("상호가 없는 건은 지도 POI 상호를 대표 상호로 보여준다", () => {
    const md = buildMarkdownReport([
      candidate({
        buildingName: NO_BUILDING_NAME,
        poi: {
          status: "verified",
          matchedCount: 1,
          respondedCount: 1,
          primaryName: "천씨씨커피 진천덕산점",
          primaryCategory: "카페",
          providers: [],
          checkedAt: "2026-11-29T00:00:00.000Z",
        },
      }),
    ]);
    expect(md).toContain("### 1. 천씨씨커피 진천덕산점 — 78점");
    expect(md).toContain("| 1 | 우선 확인 | 78 | 진천군 | 412-3 | 천씨씨커피 진천덕산점 |");
    expect(md).toContain("지도 POI 확인 · 인허가 상호 없음");
  });

  it("인허가 상호와 지도 상호가 다르면 둘 다 적는다", () => {
    const md = buildMarkdownReport([
      candidate({
        buildingName: "온달카페",
        poi: {
          status: "verified",
          matchedCount: 1,
          respondedCount: 1,
          primaryName: "성석 카페 온달",
          primaryCategory: "카페",
          providers: [],
          checkedAt: "2026-11-29T00:00:00.000Z",
        },
      }),
    ]);
    expect(md).toContain("### 1. 온달카페 — 78점");
    expect(md).toContain("상호: 온달카페 (인허가) / 지도 장소명: 성석 카페 온달");
  });
});

describe("CSV·Markdown 현장 기록", () => {
  const record = {
    visitDate: "2026-12-04",
    parkingCount: "6",
    checkedCount: 5,
    photoCount: 2,
    memo: "성토 흔적\n출입로 포장",
    updatedAt: "2026-12-10T02:14:00.000Z",
  };

  it("현장 기록이 있으면 CSV 뒤에 6칸을 덧붙인다", () => {
    const csv = buildCsv([candidate()], { bom: false, records: { "4375025000104120003": record } });
    const lines = csv.split("\r\n");
    const header = lines[0].split(",");
    expect(header).toHaveLength(CSV_COLUMNS.length + 6);
    expect(header.slice(-6)).toEqual(["현장방문일", "동시주차", "현장체크", "현장사진", "현장메모", "기록저장"]);
    expect(lines[1]).toContain("2026-12-04");
    expect(lines[1]).toContain("5/17");
    expect(lines[1]).toContain('"성토 흔적\n출입로 포장"');
    const row = candidateToRow(candidate(), 0, record);
    expect(row).toHaveLength(CSV_COLUMNS.length + 6);
    expect(row.slice(-6)).toEqual([
      "2026-12-04",
      "6",
      "5/17",
      "2",
      "성토 흔적\n출입로 포장",
      expect.stringContaining("2026"),
    ]);
  });

  it("현장 기록이 없는 후보는 빈 칸으로 두고 열은 유지한다", () => {
    const csv = buildCsv([candidate(), candidate({ id: "4375025000104130001" })], {
      bom: false,
      records: { "4375025000104130001": record },
    });
    const lines = csv.split("\r\n");
    expect(lines[0].split(",")).toHaveLength(CSV_COLUMNS.length + 6);
    expect(candidateToRow(candidate(), 0, null).slice(-6)).toEqual(["", "", "", "", "", ""]);
    expect(candidateToRow(candidate(), 0)).toHaveLength(CSV_COLUMNS.length);
  });

  it("목록에 걸리는 기록이 없으면 기존 형식 그대로", () => {
    const csv = buildCsv([candidate()], { bom: false, records: { "다른후보": record } });
    expect(csv.split("\r\n")[0]).toBe(CSV_COLUMNS.join(","));
    expect(buildCsv([candidate()], { bom: false })).toBe(buildCsv([candidate()], { bom: false, records: {} }));
  });

  it("Markdown 머리말·요약표·상세에 현장 기록을 넣는다", () => {
    const md = buildMarkdownReport([candidate()], {
      dataMode: "live",
      fieldRecords: { "4375025000104120003": record },
    });
    expect(md).toContain("현장 기록 1건 · 방문 1건 · 사진 2장");
    expect(md).toContain("이 브라우저에 저장된 현장 기록");
    expect(md).toContain("| 현장 기록 |");
    expect(md).toContain("방문 12-04 · 주차 6 · 체크 5/17 · 사진 2장");
    expect(md).toContain("- 현장 기록: 방문 2026-12-04 · 동시 주차 6대 · 체크 5/17 · 사진 2장");
    expect(md).toContain("- 현장 메모:\n  - 성토 흔적\n  - 출입로 포장");
  });

  it("현장 기록이 없으면 Markdown에 현장 기록 문구가 없다", () => {
    const md = buildMarkdownReport([candidate()], { dataMode: "live" });
    expect(md).not.toContain("현장 기록:");
    expect(md).not.toContain("| 현장 기록 |");
  });
});

describe("CSV·Markdown 민원 접수 추적", () => {
  const complaintRecord = {
    visitDate: "2026-12-19",
    parkingCount: null,
    checkedCount: 0,
    photoCount: 0,
    memo: null,
    updatedAt: "2026-12-19T02:00:00.000Z",
    complaintStatus: "submitted" as const,
    complaintRegNo: "1AA-2612-0278776",
    complaintDate: "2026-12-19",
  };

  it("민원 기록이 있으면 CSV 뒤에 민원 3열을 더하고, 기존 현장 기록 6열과 41열 기본은 그대로다", () => {
    const csv = buildCsv([candidate()], {
      bom: false,
      records: { "4375025000104120003": complaintRecord },
    });
    const lines = csv.split("\r\n");
    const header = lines[0].split(",");
    expect(header).toHaveLength(CSV_COLUMNS.length + 6 + 3);
    expect(header.slice(-9)).toEqual([
      "현장방문일",
      "동시주차",
      "현장체크",
      "현장사진",
      "현장메모",
      "기록저장",
      "민원상태",
      "민원접수번호",
      "민원접수일",
    ]);
    expect(lines[1]).toContain("1AA-2612-0278776");
    expect(lines[1]).toContain("접수완료");
    expect(lines[1].split(",").slice(-3)).toEqual(["접수완료", "1AA-2612-0278776", "2026-12-19"]);

    const plain = buildCsv([candidate()], { bom: false });
    expect(plain.split("\r\n")[0]).toBe(CSV_COLUMNS.join(","));
    const noComplaintRecord = { ...complaintRecord, complaintStatus: undefined, complaintRegNo: undefined, complaintDate: undefined };
    const noComplaintCsv = buildCsv([candidate()], {
      bom: false,
      records: { "4375025000104120003": noComplaintRecord },
    });
    expect(noComplaintCsv.split("\r\n")[0].split(",")).toHaveLength(CSV_COLUMNS.length + 6);
  });

  it("민원 기록이 없으면 CSV 열은 예전 47열 그대로다", () => {
    const record = {
      visitDate: "2026-12-04",
      parkingCount: "6",
      checkedCount: 5,
      photoCount: 2,
      memo: "성토 흔적",
      updatedAt: "2026-12-10T02:14:00.000Z",
    };
    const csv = buildCsv([candidate()], { bom: false, records: { "4375025000104120003": record } });
    expect(csv.split("\r\n")[0].split(",")).toHaveLength(CSV_COLUMNS.length + 6);
  });

  it("Markdown 머리말·요약표·상세에 민원 접수 기록을 넣는다", () => {
    const md = buildMarkdownReport([candidate()], {
      dataMode: "live",
      fieldRecords: { "4375025000104120003": complaintRecord },
    });
    expect(md).toContain("현장 기록 1건 · 방문 1건 · 민원 접수 1건");
    expect(md).toContain("방문일·동시 주차·체크·사진 장수·메모·민원 접수는 이 브라우저에 저장된 현장 기록");
    expect(md).toContain("민원 접수 12-19");
    expect(md).toContain("- 민원 접수: 접수완료 · 접수일 2026-12-19 · 접수번호 1AA-2612-0278776");
  });

  it("민원 기록이 없으면 Markdown에 민원 접수 문구가 없다", () => {
    const md = buildMarkdownReport([candidate()], {
      dataMode: "live",
      fieldRecords: {
        "4375025000104120003": { ...complaintRecord, complaintStatus: undefined, complaintRegNo: undefined, complaintDate: undefined },
      },
    });
    expect(md).not.toContain("- 민원 접수:");
    expect(md).not.toContain("민원 접수");
  });
});
