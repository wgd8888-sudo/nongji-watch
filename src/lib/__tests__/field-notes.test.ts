import { describe, expect, it } from "vitest";
import {
  applyFieldNoteToMarkdown,
  buildFieldNotesBackup,
  countFieldNotes,
  emptyFieldNote,
  complaintRecordText,
  complaintStatusOf,
  complaintSummaryText,
  FIELD_COMPLAINT_REG_NO_MAX,
  FIELD_NOTE_BACKUP_APP,
  FIELD_NOTE_BACKUP_KIND,
  FIELD_NOTE_MEMO_MAX,
  FIELD_NOTE_STORAGE_KEY,
  fieldNotesBackupFileName,
  fieldNoteSummary,
  FIELD_NOTE_VERSION,
  getFieldNote,
  hasComplaintRecord,
  hasVisitRecord,
  isDateString,
  isFieldNoteEmpty,
  kstDateString,
  mergeFieldNotes,
  normalizeComplaintStatus,
  normalizeFieldNote,
  parseFieldNotes,
  parseFieldNotesBackup,
  patchFieldNote,
  readFieldNotes,
  sanitizeComplaintRegNo,
  serializeFieldNotes,
  setFieldNote,
  toggleFieldNoteCheck,
  matchesVisitFilter,
  visitedCandidateIds,
  visitRecordMarkdown,
  writeFieldNotes,
  writeFieldNotesDetailed,
  fieldPhotosOf,
  type FieldNoteStorage,
} from "../field-notes";
import { FIELD_PHOTO_MAX, type FieldPhoto } from "../field-photos";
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

describe("현장 방문 기록 — 백업 내보내기/가져오기", () => {
  const note = (overrides: Partial<import("../field-notes").FieldNote> = {}) =>
    normalizeFieldNote({
      checkedKeys: ["parking"],
      visitDate: "2026-12-04",
      parkingCount: "5",
      memo: "점심시간 방문",
      updatedAt: "2026-12-04T02:00:00.000Z",
      ...overrides,
    });

  it("백업 JSON은 머리말과 기록을 담고, 다시 읽으면 같은 기록이 된다", () => {
    const notes = { "cand-a": note(), "cand-b": note({ checkedKeys: [], memo: "야적물" }) };
    const raw = buildFieldNotesBackup(notes, "2026-12-05T02:00:00.000Z");
    const parsed = JSON.parse(raw);
    expect(parsed.app).toBe(FIELD_NOTE_BACKUP_APP);
    expect(parsed.kind).toBe(FIELD_NOTE_BACKUP_KIND);
    expect(parsed.version).toBe(FIELD_NOTE_VERSION);
    expect(parsed.exportedAt).toBe("2026-12-05T02:00:00.000Z");
    expect(parsed.noteCount).toBe(2);
    expect(countFieldNotes(notes)).toBe(2);

    const result = parseFieldNotesBackup(raw);
    expect(result.error).toBeNull();
    expect(result.parsed).toBe(2);
    expect(result.skipped).toBe(0);
    expect(result.notes).toEqual(notes);
  });

  it("저장소 원본 형식({version, notes})도 읽는다", () => {
    const raw = serializeFieldNotes({ "cand-a": note() });
    const result = parseFieldNotesBackup(raw);
    expect(result.error).toBeNull();
    expect(result.notes["cand-a"].parkingCount).toBe("5");
  });

  it("빈 파일·깨진 JSON·다른 백업·모르는 버전은 오류 문구와 함께 빈 결과", () => {
    expect(parseFieldNotesBackup("").error).toContain("비어");
    expect(parseFieldNotesBackup("{not json").error).toContain("JSON");
    expect(parseFieldNotesBackup("[]").error).toContain("형식");
    expect(parseFieldNotesBackup(JSON.stringify({ kind: "other", notes: {} })).error).toContain(
      "백업 파일이 아닙니다",
    );
    expect(parseFieldNotesBackup(JSON.stringify({ version: 99, notes: {} })).error).toContain("버전");
    expect(parseFieldNotesBackup(JSON.stringify({ version: 1 })).error).toContain("notes");
    for (const raw of ["", "{not json", "[]"]) {
      expect(parseFieldNotesBackup(raw).notes).toEqual({});
    }
  });

  it("잘못된 항목은 버리고 몇 건을 건너뛰었는지 센다", () => {
    const raw = JSON.stringify({
      app: "nongji-watch",
      kind: "field-notes-backup",
      version: 1,
      notes: {
        "cand-a": { memo: "정상" },
        "": { memo: "아이디 없음" },
        "cand-b": { visitDate: "2026-02-30", memo: "", checkedKeys: [] },
        "cand-c": "문자열",
        "cand-d": { memo: "x".repeat(FIELD_NOTE_MEMO_MAX + 20) },
      },
    });
    const result = parseFieldNotesBackup(raw);
    expect(result.error).toBeNull();
    expect(Object.keys(result.notes).sort()).toEqual(["cand-a", "cand-d"]);
    expect(result.skipped).toBe(3);
    expect(result.notes["cand-d"].memo?.length).toBe(FIELD_NOTE_MEMO_MAX);
  });

  it("가져오기는 최신 updatedAt을 남기고, 시각이 같으면 항목을 합친다", () => {
    const base = {
      "cand-same": note(), // 02:00
      "cand-old": note({ memo: "브라우저 최신", updatedAt: "2026-12-04T05:00:00.000Z" }),
    };
    const incoming = {
      "cand-same": note({
        checkedKeys: ["paving"],
        visitDate: "2026-12-05",
        parkingCount: null,
        memo: null,
        updatedAt: "2026-12-04T02:00:00.000Z",
      }),
      "cand-old": note({ memo: "오래된 백업", updatedAt: "2026-12-03T05:00:00.000Z" }),
      "cand-new": note({ memo: "가져온 새 기록", updatedAt: "2026-12-04T09:00:00.000Z" }),
      "cand-wins": note({ memo: "백업이 더 최신", updatedAt: "2026-12-05T01:00:00.000Z" }),
    };
    const { notes, stats } = mergeFieldNotes(
      { ...base, "cand-wins": note({ memo: "브라우저 옛 기록", updatedAt: "2026-12-04T00:00:00.000Z" }) },
      incoming,
      "2026-12-05T03:00:00.000Z",
    );

    expect(stats).toEqual({ added: 1, updated: 1, kept: 1, merged: 1 });
    expect(notes["cand-new"].memo).toBe("가져온 새 기록");
    expect(notes["cand-wins"].memo).toBe("백업이 더 최신");
    expect(notes["cand-old"].memo).toBe("브라우저 최신");
    // 같은 시각 → 체크는 합집합, 기존 방문일·주차·메모는 유지
    expect(notes["cand-same"].checkedKeys).toEqual(["parking", "paving"]);
    expect(notes["cand-same"].visitDate).toBe("2026-12-04");
    expect(notes["cand-same"].parkingCount).toBe("5");
    expect(notes["cand-same"].memo).toBe("점심시간 방문");
    expect(notes["cand-same"].updatedAt).toBe("2026-12-05T03:00:00.000Z");
  });

  it("빈 가져오기·빈 기록은 병합 결과를 바꾸지 않는다", () => {
    const base = { "cand-a": note() };
    expect(mergeFieldNotes(base, {}).notes).toEqual(base);
    expect(mergeFieldNotes({}, {}).stats).toEqual({ added: 0, updated: 0, kept: 0, merged: 0 });
    expect(mergeFieldNotes(base, { "cand-b": emptyFieldNote() }).notes).toEqual(base);
    expect(mergeFieldNotes({}, { "cand-a": note() }).notes["cand-a"].parkingCount).toBe("5");
  });

  it("백업 파일명은 KST 날짜를 쓴다", () => {
    expect(fieldNotesBackupFileName("2026-12-04T14:30:00.000Z")).toBe(
      "농지워치_현장기록_백업_20261204.json",
    );
    expect(fieldNotesBackupFileName("2026-12-04T15:30:00.000Z")).toBe(
      "농지워치_현장기록_백업_20261205.json",
    );
  });
});

describe("현장 방문 기록 — 방문 기록 필터", () => {
  const visited = normalizeFieldNote({ visitDate: "2026-12-04" });
  const parked = normalizeFieldNote({ parkingCount: "6" });
  const memoOnly = normalizeFieldNote({ memo: "뒤편 성토 확인" });
  const checkedOnly = normalizeFieldNote({ checkedKeys: ["parking-lot"] });
  const notes = {
    "cand-visited": visited,
    "cand-parked": parked,
    "cand-memo": memoOnly,
    "cand-checked": checkedOnly,
  };

  it("방문일·동시 주차·메모가 있어야 방문 기록으로 본다 (체크만 한 것은 제외)", () => {
    expect(hasVisitRecord(visited)).toBe(true);
    expect(hasVisitRecord(parked)).toBe(true);
    expect(hasVisitRecord(memoOnly)).toBe(true);
    expect(hasVisitRecord(checkedOnly)).toBe(false);
    expect(hasVisitRecord(undefined)).toBe(false);
    expect(hasVisitRecord(emptyFieldNote())).toBe(false);
  });

  it("방문 기록이 있는 후보 ID만 정렬해 돌려준다", () => {
    expect(visitedCandidateIds(notes)).toEqual(["cand-memo", "cand-parked", "cand-visited"]);
    expect(visitedCandidateIds({})).toEqual([]);
  });

  it("필터는 전체·방문 기록 있음만을 구분한다", () => {
    expect(matchesVisitFilter(notes, "cand-visited", "all")).toBe(true);
    expect(matchesVisitFilter(notes, "cand-unknown", "all")).toBe(true);
    expect(matchesVisitFilter(notes, "cand-visited", "recorded")).toBe(true);
    expect(matchesVisitFilter(notes, "cand-checked", "recorded")).toBe(false);
    expect(matchesVisitFilter(notes, "cand-unknown", "recorded")).toBe(false);
    expect(matchesVisitFilter(notes, null, "recorded")).toBe(false);
  });
});

describe("현장 방문 기록 — 현장 사진 첨부", () => {
  /** 1×1 투명 PNG (실제 파일 base64) */
  const PNG_1PX =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const jpegUrl = (id: number) => `data:image/jpeg;base64,/9j/${`A`.repeat(16)}${id % 10}AAA`;
  const pngUrl = `data:image/png;base64,${PNG_1PX}`;
  const photo = (id: string, overrides: Partial<FieldPhoto> = {}): FieldPhoto => ({
    id,
    name: `${id}.jpg`,
    dataUrl: pngUrl,
    ...overrides,
  });

  it("사진을 넣지 않으면 빈 배열이고, 잘못된 사진은 버린다", () => {
    expect(normalizeFieldNote({ memo: "메모" }).photos).toEqual([]);
    expect(emptyFieldNote().photos).toEqual([]);
    const note = normalizeFieldNote({
      memo: "메모",
      photos: [
        photo("ok"),
        { id: "broken", name: "b.jpg", dataUrl: "data:image/jpeg;base64,!!!" },
        { id: "x", name: "c.jpg", dataUrl: "data:text/html;base64,PGI+" },
        "사진",
        null,
      ],
    });
    expect(fieldPhotosOf(note).map((item) => item.id)).toEqual(["ok"]);
    expect(fieldPhotosOf(null)).toEqual([]);
    expect(fieldPhotosOf({})).toEqual([]);
  });

  it("사진만 있어도 빈 기록이 아니고 방문 기록으로 인정된다", () => {
    const photoOnly = normalizeFieldNote({ photos: [photo("a")] });
    expect(isFieldNoteEmpty(photoOnly)).toBe(false);
    expect(hasVisitRecord(photoOnly)).toBe(true);
    expect(hasVisitRecord(normalizeFieldNote({ photos: [] }))).toBe(false);
    expect(serializeFieldNotes({ "cand-a": photoOnly })).toContain("data:image/png;base64,");
  });

  it("요약 문구에 사진 장수가 들어간다", () => {
    const note = normalizeFieldNote({ visitDate: "2026-12-08", photos: [photo("a"), photo("b")] });
    expect(fieldNoteSummary(note, FIELD_CHECK_ITEMS_COUNT)).toContain("사진 2장");
    expect(fieldNoteSummary(normalizeFieldNote({ memo: "메모" }), FIELD_CHECK_ITEMS_COUNT)).not.toContain("사진");
  });

  it("직렬화 → 파싱 왕복에서 사진이 보존되고 중복 id 는 하나만 남는다", () => {
    const notes = {
      "cand-a": normalizeFieldNote({
        photos: [photo("a"), photo("a", { name: "중복.jpg" }), photo("b", { dataUrl: jpegUrl(2) })],
        updatedAt: "2026-12-08T02:00:00.000Z",
      }),
    };
    const parsed = parseFieldNotes(serializeFieldNotes(notes));
    expect(parsed).toEqual(notes);
    expect(fieldPhotosOf(parsed["cand-a"])).toHaveLength(2);
  });

  it("백업 JSON 에 사진이 들어가고 다시 읽힌다", () => {
    const notes = { "cand-a": normalizeFieldNote({ photos: [photo("a")] }) };
    const raw = buildFieldNotesBackup(notes, "2026-12-08T02:00:00.000Z");
    expect(raw).toContain("data:image/png;base64,");
    const result = parseFieldNotesBackup(raw);
    expect(result.error).toBeNull();
    expect(fieldPhotosOf(result.notes["cand-a"])[0].name).toBe("a.jpg");
  });

  it("가져오기 병합은 같은 사진 id 를 중복시키지 않고 최대 장수를 지킨다", () => {
    const base = {
      "cand-a": normalizeFieldNote({
        photos: [photo("a"), photo("b")],
        updatedAt: "2026-12-08T02:00:00.000Z",
      }),
    };
    const incoming = {
      "cand-a": normalizeFieldNote({
        photos: [photo("b"), photo("c"), photo("d"), photo("e")],
        updatedAt: "2026-12-08T02:00:00.000Z",
      }),
    };
    const { notes, stats } = mergeFieldNotes(base, incoming, "2026-12-08T03:00:00.000Z");
    const merged = fieldPhotosOf(notes["cand-a"]);
    expect(stats.merged).toBe(1);
    expect(merged.map((item) => item.id)).toEqual(["a", "b", "c", "d"]);
    expect(merged.length).toBe(FIELD_PHOTO_MAX);
  });

  it("저장 공간이 가득 차면 이유를 돌려주고 기존 기록을 날리지 않는다", () => {
    const oldRaw = serializeFieldNotes({ "cand-old": normalizeFieldNote({ memo: "기존 기록" }) });
    const data: Record<string, string> = { [FIELD_NOTE_STORAGE_KEY]: oldRaw };
    const storage: FieldNoteStorage = {
      getItem(key) {
        return key in data ? data[key] : null;
      },
      setItem() {
        const error = new Error("The quota has been exceeded.");
        error.name = "QuotaExceededError";
        throw error;
      },
      removeItem(key) {
        delete data[key];
      },
    };
    const notes = { "cand-a": normalizeFieldNote({ photos: [photo("a")] }) };
    expect(writeFieldNotesDetailed(notes, storage)).toEqual({ ok: false, reason: "quota" });
    expect(writeFieldNotes(notes, storage)).toBe(false);
    expect(data[FIELD_NOTE_STORAGE_KEY]).toBe(oldRaw);
    expect(readFieldNotes(storage)["cand-old"].memo).toBe("기존 기록");
    expect(writeFieldNotesDetailed(notes, null)).toEqual({ ok: false, reason: "unavailable" });

    const brokenStorage: FieldNoteStorage = {
      getItem() {
        return null;
      },
      setItem() {
        throw new Error("blocked");
      },
    };
    expect(writeFieldNotesDetailed(notes, brokenStorage)).toEqual({ ok: false, reason: "unknown" });
  });

  it("현장 기록 Markdown 은 사진 이름만 적고 이미지 본문은 넣지 않는다", () => {
    const note = normalizeFieldNote({
      visitDate: "2026-12-08",
      photos: [photo("a", { name: "앞면.jpg", takenAt: "2026-12-08T01:00:00.000Z" })],
      updatedAt: "2026-12-08T02:00:00.000Z",
    });
    const markdown = visitRecordMarkdown(note, FIELD_CHECK_ITEMS_COUNT);
    expect(markdown).toContain("- 현장 사진:");
    expect(markdown).toContain("사진 1: 앞면.jpg");
    expect(markdown).not.toContain("base64");
  });
});

describe("현장 방문 기록 — 민원 접수 추적", () => {
  it("기본값은 미접수이고 접수번호·접수일은 비어 있다", () => {
    const empty = emptyFieldNote();
    expect(empty.complaintStatus).toBe("none");
    expect(empty.complaintRegNo).toBeNull();
    expect(empty.complaintDate).toBeNull();
    expect(isFieldNoteEmpty(empty)).toBe(true);
  });

  it("접수번호는 공백·소문자·허용 외 문자를 정리하고 40자로 자른다", () => {
    expect(sanitizeComplaintRegNo(" 1aa-2612-0278776 ")).toBe("1AA-2612-0278776");
    expect(sanitizeComplaintRegNo("1AA 2612 0278776")).toBe("1AA26120278776");
    expect(sanitizeComplaintRegNo("1AA--2612__0278776")).toBe("1AA-26120278776");
    expect(sanitizeComplaintRegNo("---")).toBeNull();
    expect(sanitizeComplaintRegNo("접수번호 없음")).toBeNull();
    expect(sanitizeComplaintRegNo(null)).toBeNull();
    expect(sanitizeComplaintRegNo(123)).toBeNull();
    expect(sanitizeComplaintRegNo("A".repeat(80))?.length).toBe(FIELD_COMPLAINT_REG_NO_MAX);
  });

  it("민원 상태는 아는 값만 받고 나머지는 미접수로 되돌린다", () => {
    expect(normalizeComplaintStatus("submitted")).toBe("submitted");
    expect(normalizeComplaintStatus("completed")).toBe("completed");
    expect(normalizeComplaintStatus("완료")).toBe("none");
    expect(normalizeComplaintStatus(undefined)).toBe("none");
  });

  it("접수번호·접수일만 넣으면 상태가 접수완료가 되고 잘못된 날짜는 버린다", () => {
    const byRegNo = normalizeFieldNote({ complaintRegNo: "1aa-2612-0278776" });
    expect(byRegNo.complaintStatus).toBe("submitted");
    expect(byRegNo.complaintRegNo).toBe("1AA-2612-0278776");
    expect(byRegNo.complaintDate).toBeNull();

    const byDate = normalizeFieldNote({ complaintDate: "2026-12-19" });
    expect(byDate.complaintStatus).toBe("submitted");
    expect(byDate.complaintDate).toBe("2026-12-19");

    expect(normalizeFieldNote({ complaintStatus: "completed", complaintDate: "2026-02-30" }).complaintDate).toBeNull();
    expect(normalizeFieldNote({ complaintStatus: "completed" }).complaintStatus).toBe("completed");
    // 상태가 미접수여도 접수번호가 있으면 접수완료로 본다
    expect(normalizeFieldNote({ complaintStatus: "none", complaintRegNo: "1AA-2612-0278776" }).complaintStatus).toBe(
      "submitted",
    );
  });

  it("민원 기록만 있어도 빈 기록이 아니고, 방문 기록으로는 세지 않는다", () => {
    const complaintOnly = normalizeFieldNote({ complaintStatus: "submitted", complaintRegNo: "1AA-2612-0278776" });
    expect(isFieldNoteEmpty(complaintOnly)).toBe(false);
    expect(hasComplaintRecord(complaintOnly)).toBe(true);
    expect(hasComplaintRecord(emptyFieldNote())).toBe(false);
    expect(hasVisitRecord(complaintOnly)).toBe(false);
    const notes = setFieldNote({}, "cand-a", complaintOnly);
    expect(Object.keys(notes)).toEqual(["cand-a"]);
  });

  it("요약과 문서 문구에 민원 상태·접수일·접수번호가 들어간다", () => {
    const note = normalizeFieldNote({
      visitDate: "2026-12-19",
      complaintStatus: "completed",
      complaintRegNo: "1AA-2612-0278776",
      complaintDate: "2026-12-09",
    });
    expect(complaintStatusOf(note)).toBe("completed");
    expect(complaintSummaryText(note)).toBe("민원 처리완료 (2026-12-09 · 1AA-2612-0278776)");
    expect(complaintRecordText(note)).toBe("처리완료 · 접수일 2026-12-09 · 접수번호 1AA-2612-0278776");
    expect(fieldNoteSummary(note)).toBe(
      "체크 0/17 · 방문 2026-12-19 · 민원 처리완료 (2026-12-09 · 1AA-2612-0278776)",
    );
    expect(complaintSummaryText(emptyFieldNote())).toBeNull();
    expect(complaintRecordText(emptyFieldNote())).toBeNull();
  });

  it("민원 기록만 있는 경우에도 현장 방문 기록 블록에 민원 접수 줄이 들어간다", () => {
    const note = normalizeFieldNote({
      complaintStatus: "submitted",
      complaintRegNo: "1AA-2612-0278776",
      complaintDate: "2026-12-19",
    });
    const md = visitRecordMarkdown(note, FIELD_CHECK_ITEMS_COUNT);
    expect(md).toContain("**현장 방문 기록**");
    expect(md).toContain("- 민원 접수: 접수완료 · 접수일 2026-12-19 · 접수번호 1AA-2612-0278776");
    expect(visitRecordMarkdown(emptyFieldNote(), FIELD_CHECK_ITEMS_COUNT)).toBe("");
  });

  it("직렬화·파싱·백업 왕복에서 민원 기록이 보존된다", () => {
    const note = normalizeFieldNote({
      complaintStatus: "completed",
      complaintRegNo: "1AA-2612-0278776",
      complaintDate: "2026-12-09",
      updatedAt: "2026-12-19T02:00:00.000Z",
    });
    const notes = { "cand-a": note };
    expect(parseFieldNotes(serializeFieldNotes(notes))).toEqual(notes);
    const backup = buildFieldNotesBackup(notes, "2026-12-19T02:00:00.000Z");
    expect(backup).toContain("1AA-2612-0278776");
    const result = parseFieldNotesBackup(backup);
    expect(result.error).toBeNull();
    expect(result.notes).toEqual(notes);
  });

  it("시각이 같은 백업 병합은 기존 민원 기록을 유지하고 빈 칸만 채운다", () => {
    const base = {
      "cand-a": normalizeFieldNote({
        complaintStatus: "submitted",
        complaintRegNo: "1AA-2612-0278776",
        updatedAt: "2026-12-19T02:00:00.000Z",
      }),
    };
    const incoming = {
      "cand-a": normalizeFieldNote({
        complaintStatus: "completed",
        complaintDate: "2026-12-19",
        updatedAt: "2026-12-19T02:00:00.000Z",
      }),
    };
    const { notes } = mergeFieldNotes(base, incoming, "2026-12-19T03:00:00.000Z");
    expect(notes["cand-a"].complaintStatus).toBe("submitted");
    expect(notes["cand-a"].complaintRegNo).toBe("1AA-2612-0278776");
    expect(notes["cand-a"].complaintDate).toBe("2026-12-19");

    const newer = mergeFieldNotes(base, {
      "cand-a": normalizeFieldNote({
        complaintStatus: "completed",
        complaintDate: "2026-12-19",
        updatedAt: "2026-12-19T05:00:00.000Z",
      }),
    });
    expect(newer.notes["cand-a"].complaintStatus).toBe("completed");
    expect(newer.stats.updated).toBe(1);
  });

  it("patchFieldNote로 민원 상태·접수번호·접수일을 갱신한다", () => {
    const once = patchFieldNote(emptyFieldNote(), { complaintRegNo: "1AA-2612-0278776" }, "2026-12-19T02:00:00.000Z");
    expect(once.complaintStatus).toBe("submitted");
    expect(once.complaintRegNo).toBe("1AA-2612-0278776");
    const done = patchFieldNote(once, { complaintStatus: "completed", complaintDate: "2026-12-19" });
    expect(done.complaintStatus).toBe("completed");
    expect(done.complaintDate).toBe("2026-12-19");
    expect(done.complaintRegNo).toBe("1AA-2612-0278776");
    const reset = patchFieldNote(done, { complaintStatus: "none", complaintRegNo: null, complaintDate: null });
    expect(reset.complaintStatus).toBe("none");
    expect(isFieldNoteEmpty(reset)).toBe(true);
  });
});
