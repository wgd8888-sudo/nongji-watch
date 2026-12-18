import { describe, expect, it } from "vitest";
import {
  ADJACENT_MIN_EMPHASIS_KEYS,
  adjacentEmphasisKeys,
  adjacentRiskOf,
  agencyNameOf,
  buildCivilComplaintDraft,
  buildComplaintDraft,
  buildFieldReport,
  EPEOPLE_URL,
  farmlandSummaryOf,
  fieldChecklist,
  fieldObservationOf,
  fieldParkingCountText,
  fieldReportFileName,
  FIELD_CHECK_GROUP_ORDER,
  FIELD_OBSERVATION_LABELS,
  groupFieldChecklist,
  markChecklistInMarkdown,
  LAND_CATEGORY_CHECK_URL,
  PARKING_AREA_PER_CAR_M2,
  parkingEstimateOf,
  sanitizeFieldMemoForComplaint,
  visitTipOf,
  type FieldNoteInput,
} from "../field-report";
import type { Candidate, FarmlandParcel } from "../types";
import { adjacentProfileOf } from "../adjacent-risk";

function parcel(overrides: Partial<FarmlandParcel> = {}): FarmlandParcel {
  return {
    pnu: "4375025330101060002",
    legalDongCode: "4375025330",
    legalDongName: "용몽리",
    jibun: "106-2",
    jimok: "전",
    areaM2: 2117.4,
    distanceM: 12.5,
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
      primaryCategory: "음식점 > 카페 > 커피전문점",
      primaryCategoryGroupCode: "CE7",
      providers: [],
      checkedAt: "2026-12-01T00:00:00.000Z",
    },
    farmlands: [parcel({ jibun: "106-2", distanceM: 12.5 }), parcel({ pnu: "4375025330101060003", jibun: "106-3", jimok: "답", distanceM: 0 })],
    landSource: "farmmap",
    farmlandStats: { total: 2, jeon: 1, dap: 1, gwa: 0, areaM2: 3000, nearestM: 0 },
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

describe("대지 여유면적 주차 추정", () => {
  it("대지 − 건축면적 여유로 수용 대수를 계산한다", () => {
    const estimate = parkingEstimateOf(candidate());
    expect(estimate).not.toBeNull();
    expect(estimate?.openAreaM2).toBe(120.4);
    expect(estimate?.cars).toBe(Math.floor(120.4 / PARKING_AREA_PER_CAR_M2));
    expect(estimate?.basis).toContain("210.5");
    expect(estimate?.basis).toContain("90.1");
    expect(estimate?.basis).toContain(`${PARKING_AREA_PER_CAR_M2}㎡/대`);
  });

  it("건축면적이 없으면 대지면적 전체를 여유면적으로 본다", () => {
    const estimate = parkingEstimateOf({ platAreaM2: 300, buildingAreaM2: 0 });
    expect(estimate?.openAreaM2).toBe(300);
    expect(estimate?.cars).toBe(10);
  });

  it("건축면적이 대지보다 커도 여유면적은 0 아래로 내려가지 않는다", () => {
    const estimate = parkingEstimateOf({ platAreaM2: 100, buildingAreaM2: 150 });
    expect(estimate?.openAreaM2).toBe(0);
    expect(estimate?.cars).toBe(0);
  });

  it("대지면적이 없으면 추정하지 않는다", () => {
    expect(parkingEstimateOf({ platAreaM2: 0, buildingAreaM2: 10 })).toBeNull();
    expect(parkingEstimateOf({ platAreaM2: Number.NaN, buildingAreaM2: 10 })).toBeNull();
  });
});

describe("인접 농지 현황 문구", () => {
  it("필지·면적·지목·최근접 거리와 출처를 한 줄로 정리한다", () => {
    const text = farmlandSummaryOf(candidate());
    expect(text).toContain("2필지");
    expect(text).toContain("전 1 · 답 1 · 과 0");
    expect(text).toContain("최근접 0m");
    expect(text).toContain("팜맵");
  });

  it("수집 대기·미조회·필지 없음 상태를 구분한다", () => {
    expect(farmlandSummaryOf(candidate({ farmlands: [], farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null }, landStatus: "pending" }))).toContain(
      "수집 대기",
    );
    expect(
      farmlandSummaryOf(
        candidate({
          farmlands: [],
          farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
          landStatus: "unconfigured",
        }),
      ),
    ).toContain("미조회");
    expect(
      farmlandSummaryOf(
        candidate({
          farmlands: [],
          farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
          landStatus: "verified",
        }),
      ),
    ).toContain("필지 없음");
  });
});

describe("현장 확인 체크리스트", () => {
  it("다섯 묶음의 항목을 모두 만들고 키가 겹치지 않는다", () => {
    const items = fieldChecklist(candidate());
    expect(items.length).toBeGreaterThanOrEqual(15);
    expect(new Set(items.map((item) => item.key)).size).toBe(items.length);
    for (const group of FIELD_CHECK_GROUP_ORDER) {
      expect(items.some((item) => item.group === group)).toBe(true);
    }
  });

  it("묶음별로 나눌 때 출력 순서를 지킨다", () => {
    const groups = groupFieldChecklist(fieldChecklist(candidate()));
    expect(groups.map((entry) => entry.group)).toEqual([...FIELD_CHECK_GROUP_ORDER]);
    expect(groups.flatMap((entry) => entry.items).length).toBe(fieldChecklist(candidate()).length);
  });

  it("성토·주차 항목에 인접 필지와 주차 수용 추정값이 붙는다", () => {
    const items = fieldChecklist(candidate());
    const fill = items.find((item) => item.key === "fill-traces");
    expect(fill?.hint).toContain("2필지");
    const count = items.find((item) => item.key === "parking-count");
    expect(count?.hint).toContain("4대");
    const location = items.find((item) => item.key === "parking-location");
    expect(location?.hint).toContain("인접 농지 주차");
  });
});

describe("방문 시간 안내", () => {
  it("차량 유입이 높은 업종은 점심·주말 시간대를 권한다", () => {
    expect(visitTipOf(candidate())).toContain("점심시간");
  });

  it("업종이 판정되지 않으면 영업 중 방문을 안내한다", () => {
    const unknown = candidate({
      buildingName: "(상호 없음)",
      detailUseName: null,
      poi: {
        status: "manual_needed",
        matchedCount: 0,
        respondedCount: 0,
        primaryName: null,
        primaryCategory: null,
        providers: [],
        checkedAt: "2026-12-01T00:00:00.000Z",
      },
    });
    expect(visitTipOf(unknown)).toContain("업종이 판정되지 않았습니다");
  });
});

describe("지자체 민원 초안", () => {
  it("수신처·제목·본문에 지번·상호·인접 필지가 들어간다", () => {
    const draft = buildComplaintDraft(candidate());
    expect(draft.agency).toBe("진천군청 농업정책과 (043-539-3500)");
    expect(draft.title).toContain("용몽리 379");
    expect(draft.title).toContain("천씨씨커피 진천덕산점");
    expect(draft.title).toContain("확인 요청");

    expect(draft.body).toContain("1. 대상 시설");
    expect(draft.body).toContain("2. 인접 농지 현황");
    expect(draft.body).toContain("3. 확인 요청 사항");
    expect(draft.body).toContain("용몽리 106-2 (전");
    expect(draft.body).toContain("용몽리 106-3 (답");
    expect(draft.body).toContain("합계 2필지");
    expect(draft.bullets[1]).toBe("인접 농지: 2필지 3,000.0㎡ (전 1 · 답 1 · 과 0 · 최근접 0m)");
    expect(draft.body).toContain("카카오맵: https://map.kakao.com/link/");
    expect(draft.body).toContain("로드뷰: https://map.kakao.com/link/roadview/");
    expect(draft.body).toContain("위반 여부를 단정하지 않습니다");
    expect(draft.body).toContain("농지전용 허가");
    expect(draft.parcels).toHaveLength(2);
    expect(draft.parcels[0].mapUrl).toContain("map.kakao.com");
  });

  it("좌표·필지가 없어도 주소 기반으로 초안을 만든다", () => {
    const draft = buildComplaintDraft(
      candidate({
        farmlands: [],
        farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
        landStatus: "pending",
      }),
    );
    expect(draft.parcels).toHaveLength(0);
    expect(draft.body).toContain("인접 필지 정보는 조회되지 않아");
    expect(draft.body).toContain(
      `https://map.kakao.com/link/search/${encodeURIComponent("충청북도 진천군 덕산읍 용몽리 379번지")}`,
    );
    expect(draft.body).not.toContain("로드뷰:");
  });

  it("로드뷰 기준 지점을 후보 지점/최근접 인접 필지로 구분해 적는다", () => {
    const nearest = buildFieldReport(candidate(), { generatedAt: "2026-12-07T00:00:00.000Z" });
    expect(nearest.draft.body).toContain("(기준: 최근접 인접 필지 좌표 (용몽리 106-3 · 0m))");
    expect(nearest.notes.join("\n")).toContain("후보 자체 좌표가 없어");
    expect(nearest.markdown).toContain("| 로드뷰 기준 | 최근접 인접 필지 좌표 (용몽리 106-3 · 0m) |");

    const own = buildFieldReport(
      candidate({ lat: 36.91, lng: 127.51, coordSource: "kakao", coordPrecision: "place" }),
      { generatedAt: "2026-12-07T00:00:00.000Z" },
    );
    expect(own.draft.body).toContain(
      "로드뷰: https://map.kakao.com/link/roadview/36.91,127.51 (기준: 후보 지점 좌표 (카카오 장소 검색))",
    );
    expect(own.notes.join("\n")).toContain("로드뷰는 후보 지점 좌표(후보 지점 좌표 (카카오 장소 검색))를 기준으로 엽니다.");
    expect(own.markdown).toContain("| 로드뷰 기준 | 후보 지점 좌표 (카카오 장소 검색) |");
  });

  it("인접 필지 법정동은 같은 법정동코드면 후보의 리 단위 이름을 쓴다", () => {
    const draft = buildComplaintDraft(
      candidate({
        farmlands: [
          parcel({ legalDongCode: "4375025330", legalDongName: "덕산읍", jibun: "106-2" }),
          parcel({ pnu: "4375025330101060009", legalDongCode: "4375033025", legalDongName: "평산리", jibun: "9" }),
        ],
      }),
    );
    expect(draft.parcels[0].jibun).toBe("용몽리 106-2");
    expect(draft.parcels[1].jibun).toBe("평산리 9");
  });

  it("층수가 없으면 지상 0층으로 쓰지 않는다", () => {
    const draft = buildComplaintDraft(candidate({ floorCount: 0 }));
    expect(draft.body).not.toContain("지상 0층");
    const withFloors = buildComplaintDraft(candidate({ floorCount: 2 }));
    expect(withFloors.body).toContain("지상 2층");
    const report = buildFieldReport(candidate({ floorCount: 0 }), { generatedAt: "2026-12-03T02:05:00.000Z" });
    expect(report.markdown).not.toContain("0층");
  });

  it("관할 행정청 이름을 시군구명으로 만든다", () => {
    expect(agencyNameOf("진천군")).toBe("진천군청 농지 담당 부서");
    expect(agencyNameOf("음성군")).toBe("음성군청 농지 담당 부서");
    expect(agencyNameOf("")).toContain("관할");
  });

  it("민원 초안과 리포트에 국민신문고 제출 링크를 넣는다", () => {
    const draft = buildComplaintDraft(candidate());
    expect(EPEOPLE_URL).toBe("https://www.epeople.go.kr");
    expect(draft.body).toContain(`국민신문고(민원 신청): ${EPEOPLE_URL}`);
    expect(draft.body).toContain("4. 참고 자료");

    const report = buildFieldReport(candidate(), { generatedAt: "2026-12-04T02:05:00.000Z" });
    expect(report.markdown).toContain(`- 수신: 진천군청 농업정책과 (043-539-3500) · 또는 [국민신문고](${EPEOPLE_URL}) > 민원 신청`);
    expect(report.markdown).toContain("국민신문고(https://www.epeople.go.kr)에서 할 수 있습니다");
  });

  it("위반을 단정하는 표현을 쓰지 않는다", () => {
    const body = buildComplaintDraft(candidate()).body;
    expect(body).not.toContain("위반입니다");
    expect(body).not.toContain("불법으로");
  });
});

describe("현장 확인 리포트", () => {  it("체크리스트·초안·유의사항을 한 문서로 묶는다", () => {
    const report = buildFieldReport(candidate(), { generatedAt: "2026-12-03T02:05:00.000Z" });
    expect(report.markdown).toContain("# 현장 확인 · 민원 초안");
    expect(report.markdown).toContain("## 1. 대상 요약");
    expect(report.markdown).toContain("## 2. 현장 확인 체크리스트");
    expect(report.markdown).toContain("## 3. 지자체 확인 요청(민원) 초안");
    expect(report.markdown).toContain("## 4. 유의사항");
    expect(report.markdown).toContain("- 생성 시각:");
    expect(report.markdown).toContain("11:05");
    expect(report.markdown).toContain(report.draft.title);
    expect(report.markdown).toContain(report.draft.body);

    const checkedLines = report.markdown.split("\n").filter((line) => line.startsWith("- [ ] "));
    expect(checkedLines).toHaveLength(report.checklist.length);
    expect(report.markdown).toContain("```text");
  });

  it("파일명은 시군구·법정동·지번·생성일(KST)로 만든다", () => {
    expect(fieldReportFileName(candidate(), "2026-12-03T02:05:00.000Z")).toBe(
      "현장확인_진천군_용몽리_379_20261203.md",
    );
    const report = buildFieldReport(candidate(), { generatedAt: "2026-12-03T02:05:00.000Z" });
    expect(report.fileName).toBe("현장확인_진천군_용몽리_379_20261203.md");
  });

  it("담당자를 지정하면 머리말에만 넣는다", () => {
    const report = buildFieldReport(candidate(), {
      generatedAt: "2026-12-03T02:05:00.000Z",
      investigator: "정호영",
    });
    expect(report.markdown).toContain("- 현장 확인 담당: 정호영");
    expect(report.draft.body).not.toContain("정호영");
  });

  it("화면에서 체크한 항목만 Markdown 체크박스로 반영한다", () => {
    const report = buildFieldReport(candidate(), { generatedAt: "2026-12-03T02:05:00.000Z" });
    const marked = markChecklistInMarkdown(report.markdown, report.checklist, ["fill-traces", "photo-front"]);
    expect(marked).toContain(`- [x] ${report.checklist.find((item) => item.key === "fill-traces")?.label}`);
    expect(marked).toContain(`- [x] ${report.checklist.find((item) => item.key === "photo-front")?.label}`);
    expect(marked.split("\n").filter((line) => line.startsWith("- [x] "))).toHaveLength(2);
    expect(marked.split("\n").filter((line) => line.startsWith("- [ ] "))).toHaveLength(
      report.checklist.length - 2,
    );
    expect(markChecklistInMarkdown(report.markdown, report.checklist, [])).toBe(report.markdown);
  });
});

describe("인접 위험 정황 ↔ 체크리스트·민원 초안 연계", () => {
  const calm = candidate({
    farmlands: [parcel({ jimok: "답", areaM2: 200, distanceM: 25 })],
    farmlandStats: { total: 1, jeon: 0, dap: 1, gwa: 0, areaM2: 200, nearestM: 25 },
  });

  it("경계·전·대규모 정황이 있으면 먼저 볼 항목을 중점으로 표시한다", () => {
    const items = fieldChecklist(candidate());
    const emphasized = items.filter((item) => item.emphasis).map((item) => item.key);
    expect(emphasized).toContain("fill-traces");
    expect(emphasized).toContain("boundary-expand");
    expect(emphasized).toContain("parking-location");
    expect(emphasized).toContain("photo-parcel");
    expect(emphasized).not.toContain("photo-front");
    expect(items.find((item) => item.key === "photo-front")?.emphasis).toBeUndefined();
  });

  it("정황이 없으면 강조하지 않는다", () => {
    expect(adjacentRiskOf(calm)).toBeNull();
    expect(adjacentEmphasisKeys(adjacentProfileOf(calm))).toEqual([]);
    expect(fieldChecklist(calm).some((item) => item.emphasis)).toBe(false);
  });

  it("'대규모'만 있는 후보도 최소 핵심 3항목을 중점으로 둔다", () => {
    // 경계·근접·전 정황은 없고 1,000㎡ 넘는 답 필지 하나만 있는 후보
    const largeOnly = candidate({
      farmlands: [parcel({ jimok: "답", areaM2: 1500, distanceM: 25 })],
      farmlandStats: { total: 1, jeon: 0, dap: 1, gwa: 0, areaM2: 1500, nearestM: 25 },
    });
    const profile = adjacentProfileOf(largeOnly);
    expect(profile.largeCount).toBe(1);
    expect(profile.touching).toBe(false);
    expect(profile.near).toBe(false);
    expect(adjacentEmphasisKeys(profile)).toEqual(ADJACENT_MIN_EMPHASIS_KEYS);
    expect(ADJACENT_MIN_EMPHASIS_KEYS).toEqual(["boundary-expand", "parking-location", "photo-parcel"]);

    const emphasized = fieldChecklist(largeOnly).filter((item) => item.emphasis);
    expect(emphasized.map((item) => item.key)).toEqual(["boundary-expand", "parking-location", "photo-parcel"]);

    const risk = adjacentRiskOf(largeOnly);
    expect(risk?.text).toBe("대규모 1곳");
    expect(risk?.emphasisKeys).toHaveLength(3);

    const report = buildFieldReport(largeOnly, { generatedAt: "2026-12-15T02:05:00.000Z" });
    expect(report.markdown).toContain("아래 체크리스트의 중점 3항목을 먼저 보고");
    expect(report.markdown).toContain(
      "- [ ] 포장·성토 구간이 후보지 경계를 넘어 인접 필지까지 이어지는가 ⚠️ 중점",
    );
    expect(report.markdown).not.toContain("성토(흙·골재 반입) 흔적이 있는가 ⚠️ 중점");
  });

  it("경계·전 정황이 함께 있으면 대규모 단독 보충은 끼어들지 않는다", () => {
    expect(adjacentEmphasisKeys(adjacentProfileOf(candidate()))).toEqual([
      "boundary-expand",
      "access-road",
      "parking-location",
      "structures",
      "photo-parcel",
      "fill-traces",
      "paving",
    ]);
  });

  it("큰 필지가 없으면 대규모 단독 보충도 없다", () => {
    const smallOnly = candidate({
      farmlands: [parcel({ jimok: "답", areaM2: 200, distanceM: 25 })],
      farmlandStats: { total: 1, jeon: 0, dap: 1, gwa: 0, areaM2: 200, nearestM: 25 },
    });
    expect(adjacentEmphasisKeys(adjacentProfileOf(smallOnly))).toEqual([]);
  });

  it("인접 필지가 없으면 강조하지 않는다", () => {
    const empty = candidate({
      farmlands: [],
      farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
    });
    expect(adjacentEmphasisKeys(adjacentProfileOf(empty))).toEqual([]);
    expect(adjacentRiskOf(empty)).toBeNull();
  });

  it("민원 초안에 구체 수치와 공식 지목 확인 링크를 넣는다", () => {
    const draft = buildComplaintDraft(candidate());
    expect(draft.bullets[2]).toContain("인접 정황: 경계 맞닿음 · 전 1곳 · 대규모 2곳");
    expect(draft.body).toContain("- 정황: 경계에 맞닿은 인접 필지 1곳");
    expect(draft.body).toContain("전(밭) 1곳 · 합계 2,117.4㎡");
    expect(draft.body).toContain("1,000㎡ 이상 큰 필지 2곳");
    expect(draft.body).toContain("지목·면적은 지적도에서 교차 확인이 필요합니다");
    expect(draft.body).toContain(
      `지목·지적도 교차 확인(토지이음, 공식·무료): ${LAND_CATEGORY_CHECK_URL}`,
    );
    // 정황 문구는 기존 순서를 깨지 않는다
    expect(draft.bullets[1]).toContain("인접 농지: 2필지");
  });

  it("정황이 없으면 초안에 정황 줄을 넣지 않는다", () => {
    const draft = buildComplaintDraft(calm);
    expect(draft.body).not.toContain("- 정황:");
    expect(draft.bullets.some((bullet) => bullet.startsWith("인접 정황:"))).toBe(false);
    expect(draft.body).toContain(`국민신문고(민원 신청): ${EPEOPLE_URL}`);
  });

  it("리포트 요약·체크리스트에 위험 정황을 적고 중점 표시를 남긴다", () => {
    const report = buildFieldReport(candidate(), { generatedAt: "2026-12-14T02:05:00.000Z" });
    expect(report.risk?.text).toBe("경계 맞닿음 · 전 1곳 · 대규모 2곳");
    expect(report.risk?.detail).toContain("필지 2곳");
    expect(report.risk?.emphasisKeys).toContain("fill-traces");
    expect(report.markdown).toContain("| 인접 위험 정황 | 경계 맞닿음 · 전 1곳 · 대규모 2곳 — 필지 2곳");
    expect(report.markdown).toContain("**⚠️ 인접 위험 정황 — 중점 확인**");
    expect(report.markdown).toContain("- 경계에 맞닿은 인접 필지 1곳");
    expect(report.markdown).toContain(
      "- [ ] 인접 농지에 성토(흙·골재 반입) 흔적이 있는가 ⚠️ 중점",
    );
    expect(report.notes[0]).toContain("인접 농지");
    expect(report.notes[1]).toContain("인접 위험 정황: 경계 맞닿음");

    const marked = markChecklistInMarkdown(report.markdown, report.checklist, ["fill-traces"]);
    expect(marked).toContain("- [x] 인접 농지에 성토(흙·골재 반입) 흔적이 있는가 ⚠️ 중점");
  });

  it("정황이 없는 후보 리포트에는 중점 표시·정황 줄이 없다", () => {
    const report = buildFieldReport(calm, { generatedAt: "2026-12-14T02:05:00.000Z" });
    expect(report.risk).toBeNull();
    expect(report.markdown).not.toContain("⚠️ 중점");
    expect(report.markdown).not.toContain("| 인접 위험 정황 |");
    expect(report.markdown).not.toContain("- 정황:");
    expect(report.notes.join("\n")).not.toContain("인접 위험 정황");
  });
});

describe("현장 확인 기록 → 민원 초안 자동 연계", () => {
  const fullNote: FieldNoteInput = {
    // 일부러 체크리스트 화면 순서와 다르게 넣어 순서 정리를 확인한다
    checkedKeys: ["photo-parcel", "parking", "paving", "fill-traces"],
    visitDate: "2026-12-18",
    parkingCount: "6",
    memo: "간판 옆 빈 점포.\n건물 뒤 전(밭) 쪽에 차량 5대가 서 있었고 흙이 새로 덮여 있었다.",
    photos: [{}, {}],
  };

  it("기록이 있으면 본문 3항에 방문일·주차·체크 정황·메모·사진을 넣고 절 번호를 이어 붙인다", () => {
    const draft = buildComplaintDraft(candidate(), { note: fullNote });
    expect(draft.body).toContain("3. 현장 확인 사항 (2026-12-18 방문)");
    expect(draft.body).toContain("- 방문일: 2026-12-18");
    expect(draft.body).toContain("- 현장 확인 동시 주차: 6대");
    expect(draft.body).toContain(
      "- 현장에서 확인된 정황: 성토(흙·골재 반입) 흔적, 아스콘·콘크리트·쇄석 새 포장 구간, 인접 농지에 주차된 차량, 인접 농지 방향 주차·야적 전경 촬영",
    );
    expect(draft.body).toContain("- 현장 메모:");
    expect(draft.body).toContain("  - 간판 옆 빈 점포.");
    expect(draft.body).toContain("  - 건물 뒤 전(밭) 쪽에 차량 5대가 서 있었고 흙이 새로 덮여 있었다.");
    expect(draft.body).toContain("- 현장 사진: 2장 촬영(제출 시 별도 첨부)");
    expect(draft.body).toContain("- 위 내용은 현장 방문 시 눈으로 확인한 사항이며, 실제 위반 여부는 담당 부서의 확인이 필요합니다.");

    // 기존 절 번호가 밀리고 순서가 자연스럽게 이어진다
    expect(draft.body).toContain("4. 확인 요청 사항");
    expect(draft.body).toContain("5. 참고 자료");
    expect(draft.body).not.toContain("3. 확인 요청 사항");
    expect(draft.body).not.toContain("4. 참고 자료");
    expect(draft.body.indexOf("2. 인접 농지 현황")).toBeLessThan(draft.body.indexOf("3. 현장 확인 사항"));
    expect(draft.body.indexOf("3. 현장 확인 사항")).toBeLessThan(draft.body.indexOf("4. 확인 요청 사항"));
    expect(draft.body.indexOf("4. 확인 요청 사항")).toBeLessThan(draft.body.indexOf("5. 참고 자료"));

    // 요지와 요약 구조에도 반영된다
    expect(draft.bullets[draft.bullets.length - 1]).toBe(
      "현장 확인: 방문 2026-12-18 · 동시 주차 6대 · 확인 항목 4개 · 메모 있음 · 사진 2장",
    );
    expect(draft.fieldObservation).toMatchObject({
      hasAny: true,
      visitDate: "2026-12-18",
      parkingCount: "6",
      parkingText: "6대",
      photoCount: 2,
      memo: fullNote.memo,
    });
    expect(draft.fieldObservation?.checkedLabels).toHaveLength(4);

    // 객관적 확인 요청 톤 유지 (법적 단정 없음)
    expect(draft.body).not.toContain("위반입니다");
    expect(draft.body).toContain("위반 여부를 단정하지 않습니다");
  });

  it("기록이 없으면 예전과 완전히 같은 초안을 만든다", () => {
    const plain = buildComplaintDraft(candidate());
    const emptyNote = buildComplaintDraft(candidate(), { note: null });
    const emptyRecord = buildComplaintDraft(candidate(), {
      note: { checkedKeys: [], visitDate: null, parkingCount: null, memo: "   ", photos: [] },
    });
    expect(emptyNote.body).toBe(plain.body);
    expect(emptyRecord.body).toBe(plain.body);
    expect(plain.body).not.toContain("현장 확인 사항");
    expect(plain.body).toContain("3. 확인 요청 사항");
    expect(plain.body).toContain("4. 참고 자료");
    expect(plain.bullets.some((bullet) => bullet.startsWith("현장 확인:"))).toBe(false);
    expect(plain.fieldObservation).toBeNull();
    expect(buildCivilComplaintDraft(candidate(), null).body).toBe(plain.body);
    expect(buildCivilComplaintDraft(candidate(), fullNote).body).toBe(
      buildComplaintDraft(candidate(), { note: fullNote }).body,
    );
  });

  it("방문일 없이 체크·주차만 있어도 날짜 없이 현장 확인 절을 넣는다", () => {
    const draft = buildComplaintDraft(candidate(), {
      note: { checkedKeys: ["parking"], visitDate: null, parkingCount: "5~6", memo: null, photos: [] },
    });
    expect(draft.body).toContain("3. 현장 확인 사항\n");
    expect(draft.body).not.toContain("3. 현장 확인 사항 (");
    expect(draft.body).not.toContain("- 방문일:");
    expect(draft.body).toContain("- 현장 확인 동시 주차: 5~6");
    expect(draft.body).toContain("- 현장에서 확인된 정황: 인접 농지에 주차된 차량");
    expect(draft.bullets.some((bullet) => bullet === "현장 확인: 동시 주차 5~6 · 확인 항목 1개")).toBe(true);
  });

  it("현장 메모는 공백·제어문자를 정리하고 개인정보로 보이는 값을 마스킹한다", () => {
    expect(sanitizeFieldMemoForComplaint("  첫 줄  \r\n\r\n\r\n  둘째\t줄  ")).toBe("첫 줄\n\n둘째 줄");
    expect(sanitizeFieldMemoForComplaint("연락처 010-1234-5678, 주민 900101-1234567, a@b.co.kr")).toBe(
      "연락처 [연락처 생략], 주민 [주민등록번호 생략], [이메일 생략]",
    );
    expect(sanitizeFieldMemoForComplaint("   ")).toBeNull();
    expect(sanitizeFieldMemoForComplaint(null)).toBeNull();

    const long = sanitizeFieldMemoForComplaint("가".repeat(700));
    expect(long).not.toBeNull();
    expect(long?.length).toBe(601);
    expect(long?.endsWith("…")).toBe(true);

    const draft = buildComplaintDraft(candidate(), {
      note: { checkedKeys: [], visitDate: null, parkingCount: null, memo: "건물주 연락처 010-9999-8888", photos: [] },
    });
    expect(draft.body).toContain("- 현장 메모: 건물주 연락처 [연락처 생략]");
    expect(draft.body).not.toContain("010-9999-8888");
  });

  it("사진만 있는 기록도 현장 사진 줄로 반영한다", () => {
    const draft = buildComplaintDraft(candidate(), {
      note: { checkedKeys: [], visitDate: null, parkingCount: null, memo: null, photos: [{}, {}] },
    });
    expect(draft.body).toContain("3. 현장 확인 사항\n");
    expect(draft.body).toContain("- 현장 사진: 2장 촬영(제출 시 별도 첨부)");
    expect(draft.bullets[draft.bullets.length - 1]).toBe("현장 확인: 사진 2장");
  });

  it("현장 기록을 리포트(.md·인쇄)에 넘기면 같은 초안 본문이 들어간다", () => {
    const report = buildFieldReport(candidate(), {
      generatedAt: "2026-12-18T02:10:00.000Z",
      note: fullNote,
    });
    expect(report.fieldObservation?.visitDate).toBe("2026-12-18");
    expect(report.draft.body).toContain("3. 현장 확인 사항 (2026-12-18 방문)");
    expect(report.markdown).toContain("3. 현장 확인 사항 (2026-12-18 방문)");
    expect(report.markdown).toContain("- 현장 확인 동시 주차: 6대");
    expect(report.markdown).toContain(
      "- 현장에서 확인된 정황: 성토(흙·골재 반입) 흔적, 아스콘·콘크리트·쇄석 새 포장 구간, 인접 농지에 주차된 차량, 인접 농지 방향 주차·야적 전경 촬영",
    );
    expect(report.markdown).toContain("- 현장 메모:");
    expect(report.markdown).toContain(report.draft.body);

    const blank = buildFieldReport(candidate(), { generatedAt: "2026-12-18T02:10:00.000Z" });
    expect(blank.fieldObservation).toBeNull();
    expect(blank.markdown).not.toContain("현장 확인 사항");
  });

  it("fieldObservationOf는 체크리스트 순서로 정리하고 17개 항목 모두 관찰 문구가 있다", () => {
    const items = fieldChecklist(candidate());
    expect(items.every((item) => typeof FIELD_OBSERVATION_LABELS[item.key] === "string")).toBe(true);

    const observation = fieldObservationOf(
      { checkedKeys: ["photo-front", "fill-traces", "unknown-key"], visitDate: "2026-12-18", parkingCount: "6", memo: "메모", photos: [] },
      items,
    );
    expect(observation.checkedLabels).toEqual(["성토(흙·골재 반입) 흔적", "후보 건물 정면(간판) 촬영"]);
    expect(observation.summaryText).toBe("방문 2026-12-18 · 동시 주차 6대 · 확인 항목 2개 · 메모 있음");
    expect(observation.hasAny).toBe(true);

    expect(fieldObservationOf(null, items).hasAny).toBe(false);
    expect(fieldObservationOf({ visitDate: "2026/12/18" }, items).visitDate).toBeNull();
    expect(fieldParkingCountText("5")).toBe("5대");
    expect(fieldParkingCountText("5~6")).toBe("5~6");
    expect(fieldParkingCountText("  ")).toBeNull();
  });
});
