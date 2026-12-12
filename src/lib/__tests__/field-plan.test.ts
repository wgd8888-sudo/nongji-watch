import { describe, expect, it } from "vitest";
import {
  FIELD_SORT_OPTIONS,
  fieldSortLabelOf,
  fieldVisitStateOf,
  matchesTownFilter,
  parseFieldSortMode,
  parseTownKeys,
  sortCandidatesForExport,
  sortCandidatesForField,
  townFileNameTag,
  townKeyOf,
  townLabelOfKey,
  townOf,
  visitPlanChipText,
  visitPlanGroupTitle,
  visitPlanGroupsOf,
  visitPlanSummaryText,
} from "../field-plan";
import { emptyFieldNote, type FieldNote, type FieldNotes } from "../field-notes";
import type { FieldRecordMap } from "../field-export";
import type { Candidate } from "../types";

function note(overrides: Partial<FieldNote> = {}): FieldNote {
  return { ...emptyFieldNote(), ...overrides };
}

/** 테스트용 후보 — 필요한 값만 덮어쓴다 */
function candidate(overrides: Partial<Candidate> = {}): Candidate {
  const address = overrides.address ?? "충청북도 진천군 덕산읍 용몽리 379번지";
  return {
    id: "4375025330103790000",
    pnu: "4375025330103790000",
    sigunguCode: "43750",
    sigunguName: "진천군",
    legalDongCode: "4375025330",
    legalDongName: "용몽리",
    jibun: "379",
    address,
    buildingName: "용몽 카페",
    mainUseName: "제2종근린생활시설",
    detailUseName: "휴게음식점",
    permitType: "허가",
    permitDate: "2025-10-10",
    platAreaM2: 299,
    totalFloorAreaM2: 119,
    buildingAreaM2: 90,
    floorCount: 1,
    platAreaPyeong: 90.4,
    poi: {
      status: "verified",
      matchedCount: 1,
      respondedCount: 1,
      primaryName: "용몽 카페",
      primaryCategory: "카페",
      providers: [],
      checkedAt: "2026-12-01T00:00:00.000Z",
    },
    farmlands: [],
    farmlandStats: { total: 0, jeon: 0, dap: 0, gwa: 0, areaM2: 0, nearestM: null },
    score: { score: 61, grade: "medium", factors: [] },
    sourceStatus: "verified",
    firstSeenAt: "2026-11-01T00:00:00.000Z",
    lastSeenAt: "2026-12-07T00:00:00.000Z",
    seenCount: 1,
    lastRunId: "run-1",
    ...overrides,
  };
}

describe("읍면(동선) 묶음 기준", () => {
  it("주소에서 리 바로 앞의 읍·면을 꺼내 쓴다", () => {
    const town = townOf(candidate());
    expect(town.label).toBe("덕산읍");
    expect(town.key).toBe("43750:덕산읍");
    expect(town.sigunguName).toBe("진천군");
    expect(townKeyOf(candidate())).toBe("43750:덕산읍");
  });

  it("같은 읍면의 다른 리는 같은 묶음으로 본다", () => {
    const a = candidate({ id: "a", legalDongName: "용몽리", address: "충청북도 진천군 덕산읍 용몽리 379번지" });
    const b = candidate({ id: "b", legalDongName: "산수리", address: "충청북도 진천군 덕산읍 산수리 66-1번지" });
    expect(townKeyOf(a)).toBe(townKeyOf(b));
  });

  it("도시 지역은 구를 건너뛰고 동 이름으로 묶는다", () => {
    const town = townOf(
      candidate({
        sigunguCode: "11500",
        sigunguName: "강서구",
        legalDongCode: "1150051000",
        legalDongName: "가양동",
        address: "서울특별시 강서구 가양동 12-3",
      }),
    );
    expect(town.label).toBe("가양동");
    expect(town.key).toBe("11500:가양동");
  });

  it("주소에 리 이름이 없어도 주소의 읍·면을 쓴다", () => {
    const town = townOf(
      candidate({ legalDongName: "덕산리", address: "충청북도 진천군 덕산읍 379-1" }),
    );
    expect(town.label).toBe("덕산읍");
  });

  it("주소가 비면 리 이름으로, 리도 없으면 법정동코드 앞 8자리로 묶는다", () => {
    expect(townOf(candidate({ legalDongName: "용몽리", address: "" })).key).toBe("43750:용몽리");
    const unknown = townOf(
      candidate({ legalDongName: "", address: "", legalDongCode: "4375025330", sigunguCode: "43750" }),
    );
    expect(unknown.key).toBe("43750:#43750253");
    expect(unknown.label).toBe("기타");
  });

  it("키에서 화면 표기를 되돌린다", () => {
    expect(townLabelOfKey("43750:덕산읍")).toBe("덕산읍");
    expect(townLabelOfKey("43750:#43750253")).toBe("기타");
    expect(townLabelOfKey("")).toBe("");
    expect(townLabelOfKey("덕산읍")).toBe("덕산읍");
  });

  it("파일 이름 꼬리표는 경로·공백 문자를 지운다", () => {
    expect(townFileNameTag("덕산읍")).toBe("덕산읍");
    expect(townFileNameTag("진천 군/덕산:읍")).toBe("진천군덕산읍");
  });

  it("URL·화면에서 온 동선 키를 정리한다", () => {
    expect(parseTownKeys("43750:덕산읍,43770:대소읍")).toEqual(["43750:덕산읍", "43770:대소읍"]);
    expect(parseTownKeys(["43750:덕산읍", "43750:덕산읍"])).toEqual(["43750:덕산읍"]);
    expect(parseTownKeys(undefined)).toEqual([]);
  });
});

describe("현장 상태(미확인 / 체크만 / 방문)", () => {
  it("기록이 없거나 비었으면 미확인", () => {
    expect(fieldVisitStateOf(null)).toBe("unvisited");
    expect(fieldVisitStateOf(undefined)).toBe("unvisited");
    expect(fieldVisitStateOf(emptyFieldNote())).toBe("unvisited");
  });

  it("체크리스트만 체크한 기록은 체크만(현장에는 아직 안 감)", () => {
    expect(fieldVisitStateOf(note({ checkedKeys: ["stain"] }))).toBe("checked");
  });

  it("방문일·동시 주차·사진 중 하나라도 있으면 방문", () => {
    expect(fieldVisitStateOf(note({ visitDate: "2026-12-04" }))).toBe("visited");
    expect(fieldVisitStateOf(note({ parkingCount: "6" }))).toBe("visited");
    expect(
      fieldVisitStateOf(
        note({
          photos: [{ id: "p1", name: "a.jpg", dataUrl: "data:image/jpeg;base64,/9j/AAAA", takenAt: null }],
        }),
      ),
    ).toBe("visited");
  });
});

describe("방문 동선 묶음", () => {
  const notes: FieldNotes = {
    "c-visited": note({ visitDate: "2026-12-04", parkingCount: "6" }),
    "c-checked": note({ checkedKeys: ["stain", "parking"] }),
  };
  const list: Candidate[] = [
    candidate({ id: "c-visited", score: { score: 61, grade: "medium", factors: [] } }),
    candidate({ id: "c-checked", score: { score: 55, grade: "medium", factors: [] } }),
    candidate({
      id: "c-unvisited",
      legalDongName: "산수리",
      address: "충청북도 진천군 덕산읍 산수리 66-1번지",
      score: { score: 48, grade: "low", factors: [] },
    }),
    candidate({
      id: "c-other-town",
      legalDongName: "성본리",
      legalDongCode: "4377025624",
      address: "충청북도 음성군 대소읍 성본리 876번지",
      sigunguCode: "43770",
      sigunguName: "음성군",
      score: { score: 70, grade: "high", factors: [] },
    }),
  ];

  it("읍면별로 묶고 미확인·체크만·방문 건수를 센다", () => {
    const groups = visitPlanGroupsOf(list, notes);
    const deoksan = groups.find((group) => group.key === "43750:덕산읍");
    expect(deoksan).toBeDefined();
    expect(deoksan?.total).toBe(3);
    expect(deoksan?.visited).toBe(1);
    expect(deoksan?.checked).toBe(1);
    expect(deoksan?.unvisited).toBe(2);
    expect(deoksan?.topScore).toBe(61);
    expect(deoksan?.unvisitedTopScore).toBe(55);
    expect(deoksan?.lastVisitDate).toBe("2026-12-04");
  });

  it("미확인이 많은 묶음이 먼저 오고, 같으면 미확인 최고점이 높은 곳이 먼저다", () => {
    const groups = visitPlanGroupsOf(list, notes);
    expect(groups.map((group) => group.key)).toEqual(["43750:덕산읍", "43770:대소읍"]);
  });

  it("점수가 높아도 모두 확인한 묶음은 뒤로 밀린다", () => {
    const allVisited: FieldNotes = {
      ...notes,
      "c-unvisited": note({ visitDate: "2026-12-01" }),
      "c-other-town": note({ visitDate: "2026-12-02" }),
    };
    const groups = visitPlanGroupsOf(list, allVisited);
    expect(groups.find((group) => group.key === "43770:대소읍")?.unvisited).toBe(0);
    expect(groups[groups.length - 1].unvisited).toBe(0);
  });

  it("같은 이름의 읍면이 두 시군구에 있으면 시군구를 붙여 구분한다", () => {
    const duplicated = [
      candidate({
        id: "d1",
        legalDongName: "신사동",
        address: "서울특별시 관악구 신사동 1-1",
        legalDongCode: "1162051000",
        sigunguCode: "11620",
        sigunguName: "관악구",
      }),
      candidate({
        id: "d2",
        legalDongName: "신사동",
        address: "서울특별시 강남구 신사동 2-2",
        legalDongCode: "1168051000",
        sigunguCode: "11680",
        sigunguName: "강남구",
      }),
    ];
    const labels = visitPlanGroupsOf(duplicated, {}).map((group) => group.label);
    expect(labels).toContain("관악구 신사동");
    expect(labels).toContain("강남구 신사동");
  });

  it("목록에 없는 후보의 기록은 세지 않는다", () => {
    const groups = visitPlanGroupsOf([list[2]], { "c-visited": notes["c-visited"] });
    expect(groups).toHaveLength(1);
    expect(groups[0].visited).toBe(0);
    expect(groups[0].unvisited).toBe(1);
  });

  it("빈 목록이면 묶음도 없다", () => {
    expect(visitPlanGroupsOf([], {})).toEqual([]);
    expect(visitPlanSummaryText([])).toBeNull();
  });

  it("묶음 칩 문구는 미확인/전체를 보여 주고, 다 확인하면 확인 완료", () => {
    const [first] = visitPlanGroupsOf(list, notes);
    expect(visitPlanChipText(first)).toBe("미확인 2/3");
    expect(visitPlanChipText({ ...first, unvisited: 0 })).toBe("확인 완료");
  });

  it("묶음 설명에는 방문·최고점·최근 방문일이 들어간다", () => {
    const [first] = visitPlanGroupsOf(list, notes);
    const title = visitPlanGroupTitle(first);
    expect(title).toContain("진천군 덕산읍");
    expect(title).toContain("후보 3건");
    expect(title).toContain("미확인 2건");
    expect(title).toContain("체크만 1건");
    expect(title).toContain("방문 1건");
    expect(title).toContain("최고 61점");
    expect(title).toContain("최근 방문 2026-12-04");
  });

  it("동선 요약은 미확인 합계와 첫 방문지를 알려 준다", () => {
    const groups = visitPlanGroupsOf(list, notes);
    expect(visitPlanSummaryText(groups)).toBe("동선 2곳 · 미확인 3건 — 덕산읍 2건부터");
  });

  it("모두 확인했으면 요약이 완료를 알린다", () => {
    const groups = visitPlanGroupsOf([list[0]], notes);
    expect(visitPlanSummaryText(groups)).toBe("동선 1곳 · 미확인 0건 — 모두 확인했습니다");
  });
});

describe("현장 목록 정렬", () => {
  const notes: FieldNotes = { visited: note({ visitDate: "2026-12-04" }) };
  const list: Candidate[] = [
    candidate({ id: "a", score: { score: 40, grade: "low", factors: [] } }),
    candidate({ id: "visited", score: { score: 90, grade: "high", factors: [] } }),
    candidate({ id: "b", score: { score: 60, grade: "medium", factors: [] } }),
  ];

  it("기본 우선순위는 들어온 순서를 그대로 둔다", () => {
    expect(sortCandidatesForField(list, notes, "priority").map((item) => item.id)).toEqual([
      "a",
      "visited",
      "b",
    ]);
    expect(list.map((item) => item.id)).toEqual(["a", "visited", "b"]);
  });

  it("미확인·고득점은 방문한 후보를 뒤로 보내고 점수 높은 순으로 세운다", () => {
    expect(sortCandidatesForField(list, notes, "unvisited").map((item) => item.id)).toEqual([
      "b",
      "a",
      "visited",
    ]);
  });

  it("점수 높은 순은 기록과 무관하게 점수만 본다", () => {
    expect(sortCandidatesForField(list, notes, "score").map((item) => item.id)).toEqual([
      "visited",
      "b",
      "a",
    ]);
  });

  it("같은 점수는 원래 순서를 지킨다(안정 정렬)", () => {
    const same = [
      candidate({ id: "x", score: { score: 50, grade: "low", factors: [] } }),
      candidate({ id: "y", score: { score: 50, grade: "low", factors: [] } }),
      candidate({ id: "z", score: { score: 50, grade: "low", factors: [] } }),
    ];
    expect(sortCandidatesForField(same, {}, "score").map((item) => item.id)).toEqual(["x", "y", "z"]);
  });

  it("내보내기 정렬은 서버가 받은 현장 기록으로 방문 여부를 판단한다", () => {
    const records: FieldRecordMap = {
      visited: {
        visitDate: "2026-12-04",
        parkingCount: "6",
        checkedCount: 0,
        photoCount: 0,
        memo: null,
        updatedAt: "2026-12-04T05:00:00.000Z",
      },
    };
    expect(sortCandidatesForExport(list, "unvisited", records).map((item) => item.id)).toEqual([
      "b",
      "a",
      "visited",
    ]);
    expect(sortCandidatesForExport(list, "priority", records).map((item) => item.id)).toEqual([
      "a",
      "visited",
      "b",
    ]);
  });

  it("정렬 값 파싱·표기", () => {
    expect(parseFieldSortMode("unvisited")).toBe("unvisited");
    expect(parseFieldSortMode("SCORE")).toBe("score");
    expect(parseFieldSortMode("???")).toBe("priority");
    expect(parseFieldSortMode(undefined)).toBe("priority");
    expect(fieldSortLabelOf("unvisited")).toBe("미확인 · 고득점");
    expect(FIELD_SORT_OPTIONS.map((option) => option.value)).toEqual(["priority", "unvisited", "score"]);
  });
});

describe("동선 필터", () => {
  it("선택이 없으면 모두 통과한다", () => {
    expect(matchesTownFilter(candidate(), [])).toBe(true);
  });

  it("선택한 읍면만 통과한다", () => {
    expect(matchesTownFilter(candidate(), ["43750:덕산읍"])).toBe(true);
    expect(matchesTownFilter(candidate(), ["43770:대소읍"])).toBe(false);
  });
});
