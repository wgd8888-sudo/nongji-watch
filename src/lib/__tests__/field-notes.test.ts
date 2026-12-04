import { describe, expect, it } from "vitest";
import {
  applyFieldNoteToMarkdown,
  emptyFieldNote,
  FIELD_NOTE_MEMO_MAX,
  FIELD_NOTE_STORAGE_KEY,
  fieldNoteSummary,
  FIELD_NOTE_VERSION,
  getFieldNote,
  isDateString,
  isFieldNoteEmpty,
  kstDateString,
  normalizeFieldNote,
  parseFieldNotes,
  patchFieldNote,
  readFieldNotes,
  serializeFieldNotes,
  setFieldNote,
  toggleFieldNoteCheck,
  visitRecordMarkdown,
  writeFieldNotes,
  type FieldNoteStorage,
} from "../field-notes";
import { buildFieldReport, FIELD_CHECK_ITEMS_COUNT, fieldChecklist } from "../field-report";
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

/** 테스트용 가짜 localStorage */
function fakeStorage(initial: Record<string, string> = {}): FieldNoteStorage & { data: Record<string, string> } {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    getItem(key) {
      return key in data ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = value;
    },
    removeItem(key) {
      delete data[key];
    },
  };
}

describe("현장 방문 기록 — 정규화", () => {
  it("빈 값·잘못된 값은 빈 기록이 된다", () => {
    expect(normalizeFieldNote(null)).toEqual(emptyFieldNote());
    expect(normalizeFieldNote("text")).toEqual(emptyFieldNote());
    expect(normalizeFieldNote({ checkedKeys: "parking", visitDate: 20261204, memo: 3 })).toEqual(emptyFieldNote());
    expect(isFieldNoteEmpty(emptyFieldNote())).toBe(true);
  });

  it("체크 키는 trim·중복 제거하고 문자열이 아닌 값은 버린다", () => {
    const note = normalizeFieldNote({
      checkedKeys: [" parking ", "parking", "", 42, "paving"],
    });
    expect(note.checkedKeys).toEqual(["parking", "paving"]);
  });

  it("방문일은 실제 달력 날짜만 받는다", () => {
    expect(isDateString("2026-12-04")).toBe(true);
    expect(isDateString("2026-02-30")).toBe(false);
    expect(isDateString("2026-13-01")).toBe(false);
    expect(isDateString("2026/12/04")).toBe(false);
    expect(normalizeFieldNote({ visitDate: "2026-02-30" }).visitDate).toBeNull();
    expect(normalizeFieldNote({ visitDate: "2026-12-04" }).visitDate).toBe("2026-12-04");
  });

  it("주차 대수는 숫자도 문자열로, 메모는 줄바꿈 보존·길이 제한", () => {
    expect(normalizeFieldNote({ parkingCount: 5 }).parkingCount).toBe("5");
    expect(normalizeFieldNote({ parkingCount: "  5~6 " }).parkingCount).toBe("5~6");
    expect(normalizeFieldNote({ parkingCount: "" }).parkingCount).toBeNull();
    const longMemo = "가".repeat(FIELD_NOTE_MEMO_MAX + 50);
    const note = normalizeFieldNote({ memo: longMemo });
    expect(note.memo?.length).toBe(FIELD_NOTE_MEMO_MAX);
    expect(normalizeFieldNote({ memo: "첫줄\r\n둘째줄" }).memo).toBe("첫줄\n둘째줄");
  });
});

describe("현장 방문 기록 — 저장 포맷(직렬화/파싱)", () => {
  it("직렬화 → 파싱 왕복에서 값이 같다", () => {
    const notes = {
      "4375025330103790000": normalizeFieldNote({
        checkedKeys: ["parking", "paving"],
        visitDate: "2026-12-04",
        parkingCount: "7",
        memo: "점심시간 방문\n인접 전 106-2에 승용 3대 주차",
        updatedAt: "2026-12-04T02:10:00.000Z",
      }),
    };
    const raw = serializeFieldNotes(notes);
    const parsed = JSON.parse(raw);
    expect(parsed.version).toBe(FIELD_NOTE_VERSION);
    expect(parseFieldNotes(raw)).toEqual(notes);
  });

  it("저장 문자열이 깨졌거나 버전이 다르면 빈 묶음", () => {
    expect(parseFieldNotes(null)).toEqual({});
    expect(parseFieldNotes("")).toEqual({});
    expect(parseFieldNotes("{not json")).toEqual({});
    expect(parseFieldNotes("[]")).toEqual({});
    expect(parseFieldNotes(JSON.stringify({ version: 99, notes: { a: { memo: "x" } } }))).toEqual({});
  });

  it("빈 기록은 저장 문자열에 남기지 않는다", () => {
    const notes = setFieldNote({ "cand-a": normalizeFieldNote({ memo: "메모" }) }, "cand-a", emptyFieldNote());
    expect(notes).toEqual({});
    expect(serializeFieldNotes({ "cand-a": emptyFieldNote() })).toBe(
      JSON.stringify({ version: FIELD_NOTE_VERSION, notes: {} }),
    );
  });

  it("getId가 없으면 빈 기록을 돌려주고, 다른 후보 기록은 건드리지 않는다", () => {
    const base = setFieldNote({}, "cand-a", normalizeFieldNote({ visitDate: "2026-12-04" }));
    const next = setFieldNote(base, "cand-b", normalizeFieldNote({ parkingCount: "3" }));
    expect(getFieldNote(next, "cand-a").visitDate).toBe("2026-12-04");
    expect(getFieldNote(next, "cand-b").parkingCount).toBe("3");
    expect(getFieldNote(next, null)).toEqual(emptyFieldNote());
    expect(getFieldNote(next, "없는후보")).toEqual(emptyFieldNote());
  });

  it("localStorage 읽기·쓰기 (저장소가 없거나 실패해도 화면은 계속)", () => {
    const storage = fakeStorage();
    expect(readFieldNotes(storage)).toEqual({});
    const notes = setFieldNote({}, "cand-a", normalizeFieldNote({ memo: "야적물: 폐타이어" }));
    expect(writeFieldNotes(notes, storage)).toBe(true);
    expect(storage.data[FIELD_NOTE_STORAGE_KEY]).toContain("폐타이어");
    expect(readFieldNotes(storage)).toEqual(notes);

    expect(readFieldNotes(null)).toEqual({});
    expect(writeFieldNotes(notes, null)).toBe(false);
    const broken: FieldNoteStorage = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("quota");
      },
    };
    expect(readFieldNotes(broken)).toEqual({});
    expect(writeFieldNotes(notes, broken)).toBe(false);
  });
});

describe("현장 방문 기록 — 체크·메모 갱신과 요약", () => {
  it("체크 토글이 저장 시각과 함께 반영된다", () => {
    const once = toggleFieldNoteCheck(emptyFieldNote(), "parking", "2026-12-04T02:00:00.000Z");
    expect(once.checkedKeys).toEqual(["parking"]);
    expect(once.updatedAt).toBe("2026-12-04T02:00:00.000Z");
    const twice = toggleFieldNoteCheck(once, "parking", "2026-12-04T02:01:00.000Z");
    expect(twice.checkedKeys).toEqual([]);
  });

  it("방문일·주차·메모 부분 갱신은 넘긴 항목만 바꾼다", () => {
    const note = toggleFieldNoteCheck(emptyFieldNote(), "parking");
    const patched = patchFieldNote(note, { visitDate: "2026-12-04", parkingCount: "6" }, "2026-12-04T03:00:00.000Z");
    expect(patched.checkedKeys).toEqual(["parking"]);
    expect(patched.visitDate).toBe("2026-12-04");
    expect(patched.parkingCount).toBe("6");
    expect(patched.updatedAt).toBe("2026-12-04T03:00:00.000Z");
    expect(patchFieldNote(patched, { memo: "인접 필지까지 포장" }).visitDate).toBe("2026-12-04");
  });

  it("요약 한 줄과 KST 오늘 날짜", () => {
    const note = patchFieldNote(
      toggleFieldNoteCheck(emptyFieldNote(), "parking"),
      { visitDate: "2026-12-04", parkingCount: "5" },
      "2026-12-04T02:00:00.000Z",
    );
    expect(fieldNoteSummary(note, FIELD_CHECK_ITEMS_COUNT)).toBe("체크 1/17 · 방문 2026-12-04 · 동시 주차 5대");
    expect(fieldNoteSummary(emptyFieldNote(), FIELD_CHECK_ITEMS_COUNT)).toBe("체크 0/17");
    expect(kstDateString(new Date("2026-12-03T15:30:00.000Z"))).toBe("2026-12-04");
    expect(kstDateString(new Date("2026-12-03T14:30:00.000Z"))).toBe("2026-12-03");
  });

  it("체크리스트는 17항목 고정", () => {
    expect(fieldChecklist(candidate())).toHaveLength(FIELD_CHECK_ITEMS_COUNT);
  });
});

describe("현장 방문 기록 — 리포트 반영", () => {
  const report = buildFieldReport(candidate(), { generatedAt: "2026-12-04T02:00:00.000Z" });
  const items = report.checklist;

  it("방문 기록이 없으면 체크리스트 블록을 넣지 않는다", () => {
    expect(visitRecordMarkdown(emptyFieldNote(), items.length)).toBe("");
    const markdown = applyFieldNoteToMarkdown(report.markdown, items, emptyFieldNote());
    expect(markdown).not.toContain("현장 방문 기록");
    expect(markdown).not.toContain("- [x]");
  });

  it("체크만 있으면 체크박스만 `- [x]`로 바뀐다", () => {
    const note = toggleFieldNoteCheck(emptyFieldNote(), items[0].key);
    const markdown = applyFieldNoteToMarkdown(report.markdown, items, note);
    expect(markdown).toContain(`- [x] ${items[0].label}`);
    expect(markdown).toContain(`- [ ] ${items[1].label}`);
    expect(markdown).not.toContain("현장 방문 기록");
  });

  it("방문일·주차·메모가 체크리스트 섹션 아래에 들어간다", () => {
    const note = normalizeFieldNote({
      checkedKeys: [items[0].key, items[3].key],
      visitDate: "2026-12-04",
      parkingCount: "6",
      memo: "점심시간 방문\n인접 전 106-2에 승용 3대",
      updatedAt: "2026-12-04T02:10:00.000Z",
    });
    const markdown = applyFieldNoteToMarkdown(report.markdown, items, note);
    expect(markdown).toContain(`- [x] ${items[0].label}`);
    const anchorIndex = markdown.indexOf("## 2. 현장 확인 체크리스트");
    const recordIndex = markdown.indexOf("**현장 방문 기록**");
    const section3Index = markdown.indexOf("## 3. 지자체 확인 요청");
    expect(anchorIndex).toBeGreaterThanOrEqual(0);
    expect(recordIndex).toBeGreaterThan(anchorIndex);
    expect(recordIndex).toBeLessThan(section3Index);
    expect(markdown).toContain("- 방문일: 2026-12-04");
    expect(markdown).toContain("- 현장 확인 동시 주차: 6대");
    expect(markdown).toContain("- 체크 항목: 2/17");
    expect(markdown).toContain("  - 점심시간 방문");
    expect(markdown).toContain("  - 인접 전 106-2에 승용 3대");
  });

  it("체크리스트 제목이 없는 문서에도 기록을 붙일 수 있다", () => {
    const note = normalizeFieldNote({ visitDate: "2026-12-04", parkingCount: "2" });
    const markdown = applyFieldNoteToMarkdown("# 제목\n\n본문", items, note);
    expect(markdown).toContain("# 제목");
    expect(markdown).toContain("**현장 방문 기록**");
    expect(markdown).toContain("- 현장 확인 동시 주차: 2대");
  });
});
