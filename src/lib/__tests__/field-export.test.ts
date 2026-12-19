import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FIELD_COMPLAINT_COLUMNS,
  FIELD_RECORD_COLUMNS,
  FIELD_RECORD_EXPORT_MAX,
  fieldRecordCells,
  fieldRecordComplaintCells,
  fieldRecordComplaintText,
  fieldRecordLine,
  fieldRecordOf,
  fieldRecordShortText,
  fieldRecordSummaryText,
  fieldRecordsFor,
  hasFieldComplaint,
  hasFieldVisit,
  parseFieldRecords,
  type FieldRecordExport,
} from "../field-export";
import { emptyFieldNote, type FieldNote, type FieldNotes } from "../field-notes";
import type { FieldPhoto } from "../field-photos";
import { exportFileNameOf, exportRequestBody, exportUrlOf, requestExport } from "../export-download";

function note(overrides: Partial<FieldNote> = {}): FieldNote {
  return { ...emptyFieldNote(), ...overrides };
}

function photo(name: string): FieldPhoto {
  return {
    id: `photo-${name}`,
    name,
    dataUrl: "data:image/jpeg;base64,/9j/AAAA",
    takenAt: "2026-12-09T02:00:00.000Z",
  };
}

describe("현장 기록 내보내기 요약", () => {
  it("방문일·주차·체크·사진·메모를 요약으로 만든다", () => {
    const record = fieldRecordOf(
      note({
        checkedKeys: ["a", "b", "c", "d", "e"],
        visitDate: "2026-12-04",
        parkingCount: "6",
        memo: "성토 흔적, 출입로 포장",
        photos: [photo("a.jpg"), photo("b.jpg")],
        updatedAt: "2026-12-04T05:00:00.000Z",
      }),
    );
    expect(record).toEqual({
      visitDate: "2026-12-04",
      parkingCount: "6",
      checkedCount: 5,
      photoCount: 2,
      memo: "성토 흔적, 출입로 포장",
      updatedAt: "2026-12-04T05:00:00.000Z",
    });
  });

  it("체크만 한 기록도 체크 수를 남긴다(방문일은 지어내지 않는다)", () => {
    const record = fieldRecordOf(note({ checkedKeys: ["a", "b"], updatedAt: "2026-12-10T01:00:00.000Z" }));
    expect(record).not.toBeNull();
    expect(record?.visitDate).toBeNull();
    expect(record?.checkedCount).toBe(2);
    expect(record?.photoCount).toBe(0);
    expect(hasFieldVisit(record)).toBe(false);
  });

  it("빈 기록·없는 기록은 null", () => {
    expect(fieldRecordOf(null)).toBeNull();
    expect(fieldRecordOf(undefined)).toBeNull();
    expect(fieldRecordOf(emptyFieldNote())).toBeNull();
  });

  it("달력에 없는 방문일(2/30)은 버리고 나머지는 남긴다", () => {
    const record = fieldRecordOf(note({ visitDate: "2026-02-30", parkingCount: "3" }));
    expect(record?.visitDate).toBeNull();
    expect(record?.parkingCount).toBe("3");
  });

  it("사진은 장수만 세고 본문(data URL)은 담지 않는다", () => {
    const record = fieldRecordOf(note({ photos: [photo("a.jpg"), photo("b.jpg"), photo("c.jpg")] }));
    expect(record?.photoCount).toBe(3);
    expect(JSON.stringify(record)).not.toContain("data:image");
  });

  it("목록에 있는 후보의 기록만 골라 키를 정렬한다", () => {
    const notes: FieldNotes = {
      b: note({ visitDate: "2026-12-05" }),
      a: note({ checkedKeys: ["x"] }),
      c: note({ memo: "관찰" }),
    };
    const records = fieldRecordsFor(notes, ["c", "a", "없는후보"]);
    expect(Object.keys(records)).toEqual(["a", "c"]);
    expect(records.a.checkedCount).toBe(1);
    expect(records.c.memo).toBe("관찰");
  });

  it("기록 수 상한을 넘지 않는다", () => {
    const notes: FieldNotes = {};
    for (let index = 0; index < FIELD_RECORD_EXPORT_MAX + 5; index += 1) {
      notes[`id-${index}`] = note({ checkedKeys: ["x"] });
    }
    expect(Object.keys(fieldRecordsFor(notes))).toHaveLength(FIELD_RECORD_EXPORT_MAX);
  });
});

describe("서버가 받은 기록 검증", () => {
  it("정상 값을 받아들이고 공백·형식을 정리한다", () => {
    const records = parseFieldRecords({
      "id-1": {
        visitDate: " 2026-12-04 ",
        parkingCount: 6,
        checkedCount: "5",
        photoCount: 2,
        memo: "  메모  ",
        updatedAt: "2026-12-04T05:00:00.000Z",
      },
    });
    expect(records["id-1"]).toEqual({
      visitDate: "2026-12-04",
      parkingCount: "6",
      checkedCount: 5,
      photoCount: 2,
      memo: "메모",
      updatedAt: "2026-12-04T05:00:00.000Z",
    });
  });

  it("범위 밖 값은 버린다 — 사진 5장·체크 500·잘못된 날짜·해석 불가 시각", () => {
    const records = parseFieldRecords({
      "id-1": {
        visitDate: "2026-13-01",
        photoCount: 5,
        checkedCount: 500,
        parkingCount: "6",
        updatedAt: "어제",
      },
    });
    expect(records["id-1"]).toEqual({
      visitDate: null,
      parkingCount: "6",
      checkedCount: 0,
      photoCount: 0,
      memo: null,
      updatedAt: null,
    });
  });

  it("빈 값·잘못된 항목·객체가 아닌 입력은 담지 않는다", () => {
    expect(parseFieldRecords(null)).toEqual({});
    expect(parseFieldRecords("기록")).toEqual({});
    expect(parseFieldRecords([{ visitDate: "2026-12-01" }])).toEqual({});
    expect(parseFieldRecords({ "": { checkedCount: 2 }, "id-2": { checkedCount: 0 } })).toEqual({});
    expect(parseFieldRecords({ "id-3": "문자열" })).toEqual({});
  });

  it("메모는 저장 규칙과 같은 2,000자로 자른다", () => {
    const records = parseFieldRecords({ "id-1": { memo: "가".repeat(2500) } });
    expect(records["id-1"].memo).toHaveLength(2000);
  });

  it("담을 것이 없으면 빈 묶음", () => {
    expect(parseFieldRecords({ "id-1": { checkedCount: "0", memo: "" } })).toEqual({});
  });
});

describe("내보내기 표기", () => {
  const record: FieldRecordExport = {
    visitDate: "2026-12-04",
    parkingCount: "6",
    checkedCount: 5,
    photoCount: 2,
    memo: "메모",
    updatedAt: "2026-12-10T02:14:00.000Z",
  };

  it("Markdown 한 줄에 방문·주차·체크·사진·저장 시각을 적는다", () => {
    const line = fieldRecordLine(record);
    expect(line).toContain("방문 2026-12-04");
    expect(line).toContain("동시 주차 6대");
    expect(line).toContain("체크 5/17");
    expect(line).toContain("사진 2장");
    expect(line).toContain("저장");
  });

  it("방문일이 없으면 날짜를 지어내지 않고 '방문 기록'으로 적는다", () => {
    const line = fieldRecordLine({ ...record, visitDate: null, parkingCount: "4" });
    expect(line).toContain("방문 기록");
    expect(line).not.toContain("방문 2026");
  });

  it("짧은 표기는 방문일을 MM-DD로 줄이고, 기록이 없으면 '-'", () => {
    expect(fieldRecordShortText(record)).toBe("방문 12-04 · 주차 6 · 체크 5/17 · 사진 2장");
    expect(fieldRecordShortText(null)).toBe("-");
  });

  it("요약 문구는 기록·방문·사진 장수를 센다", () => {
    expect(
      fieldRecordSummaryText([
        record,
        { ...record, visitDate: null, parkingCount: null, memo: null, photoCount: 0 },
      ]),
    ).toBe(
      "현장 기록 2건 · 방문 1건 · 사진 2장",
    );
    expect(fieldRecordSummaryText([])).toBeNull();
  });

  it("CSV 칸 6개를 만들고 기록이 없으면 빈 칸 6개", () => {
    expect(fieldRecordCells(record)).toHaveLength(FIELD_RECORD_COLUMNS.length);
    expect(fieldRecordCells(record)[0]).toBe("2026-12-04");
    expect(fieldRecordCells(record)[2]).toBe("5/17");
    expect(fieldRecordCells(record)[3]).toBe("2");
    expect(fieldRecordCells(null)).toEqual(FIELD_RECORD_COLUMNS.map(() => ""));
  });
});

describe("내보내기 요청", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const notes: FieldNotes = {
    "id-1": note({ visitDate: "2026-12-04", parkingCount: "6", photos: [photo("a.jpg")] }),
    "id-2": note({ checkedKeys: ["x"] }),
  };

  it("기록이 없으면 본문 없이 GET으로 받는다", () => {
    expect(exportRequestBody({}, ["id-1"])).toBeNull();
    expect(exportRequestBody(null)).toBeNull();
    expect(exportRequestBody(notes, ["없는후보"])).toBeNull();
  });

  it("기록이 있으면 사진 본문 없이 요약만 담는다", () => {
    const body = exportRequestBody(notes, ["id-1"]);
    expect(body).not.toBeNull();
    const parsed = JSON.parse(body!) as { notes: Record<string, FieldRecordExport> };
    expect(Object.keys(parsed.notes)).toEqual(["id-1"]);
    expect(parsed.notes["id-1"].photoCount).toBe(1);
    expect(body).not.toContain("data:image");
  });

  it("요청 주소는 기존 링크 형식과 같다", () => {
    expect(exportUrlOf("csv")).toBe("/api/export?format=csv");
    expect(exportUrlOf("md", "grade=high")).toBe("/api/export?format=md&grade=high");
    expect(exportUrlOf("md", "&grade=high")).toBe("/api/export?format=md&grade=high");
  });

  it("기록이 있으면 POST로 보내고, 성공하면 현장 기록 포함으로 표시한다", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response("\uFEFF헤더", { status: 200 });
    });

    const result = await requestExport("csv", "grade=high", { notes, ids: ["id-1", "id-2"] });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("/api/export?format=csv&grade=high");
    expect(calls[0].init?.method).toBe("POST");
    expect(result.withFieldNotes).toBe(true);
  });

  it("POST를 받지 못하면 GET으로 다시 받아 파일은 받는다", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response("본문", { status: init?.method === "POST" ? 405 : 200 });
    });

    const result = await requestExport("csv", "", { notes });
    expect(calls).toHaveLength(2);
    expect(calls[1].init?.method).toBeUndefined();
    expect(result.withFieldNotes).toBe(false);
    expect(result.response.status).toBe(200);
  });

  it("기록이 없으면 처음부터 GET 한 번", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response("본문", { status: 200 });
    });

    const result = await requestExport("md", "vehicle=high", { notes: {} });
    expect(calls).toHaveLength(1);
    expect(result.withFieldNotes).toBe(false);
  });

  it("응답 헤더의 한글 파일 이름을 풀고, 없거나 깨졌으면 기본 이름", () => {
    const ok = new Response("", {
      headers: { "Content-Disposition": `attachment; filename="x.csv"; filename*=UTF-8''${encodeURIComponent("농지법_위반_후보_20261211_현장기록.csv")}` },
    });
    expect(exportFileNameOf(ok, "csv")).toBe("농지법_위반_후보_20261211_현장기록.csv");
    expect(exportFileNameOf(new Response(""), "md")).toBe("농지법_위반_후보.md");
    const broken = new Response("", { headers: { "Content-Disposition": "attachment; filename*=UTF-8''%E0%A4%A;" } });
    expect(exportFileNameOf(broken, "csv")).toBe("농지법_위반_후보.csv");
  });
});

describe("현장 기록 내보내기 — 민원 접수 추적", () => {
  it("민원 기록이 있으면 접수 상태·번호·접수일을 요약에 담고 없으면 키를 넣지 않는다", () => {
    const record = fieldRecordOf(
      note({
        complaintStatus: "submitted",
        complaintRegNo: "1aa-2612-0278776",
        complaintDate: "2026-12-19",
        updatedAt: "2026-12-19T02:00:00.000Z",
      }),
    );
    expect(record).toEqual({
      visitDate: null,
      parkingCount: null,
      checkedCount: 0,
      photoCount: 0,
      memo: null,
      updatedAt: "2026-12-19T02:00:00.000Z",
      complaintStatus: "submitted",
      complaintRegNo: "1AA-2612-0278776",
      complaintDate: "2026-12-19",
    });
    expect(hasFieldVisit(record)).toBe(false);
    expect(hasFieldComplaint(record)).toBe(true);
    const withoutComplaint = fieldRecordOf(note({ memo: "메모" }));
    expect(withoutComplaint && "complaintStatus" in withoutComplaint).toBe(false);
  });

  it("민원 기록만 있는 후보도 빈 기록이 아니다", () => {
    const record = fieldRecordOf(note({ complaintStatus: "completed" }));
    expect(record).not.toBeNull();
    expect(record?.complaintStatus).toBe("completed");
    expect(record?.complaintRegNo).toBeNull();
    expect(record?.complaintDate).toBeNull();
  });

  it("서버가 받은 민원 기록을 검증한다 — 잘못된 값은 버리고 번호만 있으면 접수완료", () => {
    const parsed = parseFieldRecords({
      "id-1": {
        complaintRegNo: " 1aa-2612-0278776 ",
        complaintDate: "2026-12-19",
        memo: "메모",
      },
      "id-2": {
        complaintStatus: "completed",
        complaintDate: "2026-02-30",
        complaintRegNo: "접수번호 없음",
      },
      "id-3": { complaintStatus: "아무거나", complaintRegNo: "---" },
    });
    expect(parsed["id-1"].complaintStatus).toBe("submitted");
    expect(parsed["id-1"].complaintRegNo).toBe("1AA-2612-0278776");
    expect(parsed["id-1"].complaintDate).toBe("2026-12-19");
    expect(parsed["id-2"].complaintStatus).toBe("completed");
    expect(parsed["id-2"].complaintDate).toBeNull();
    expect(parsed["id-2"].complaintRegNo).toBeNull();
    expect(parsed["id-3"]).toBeUndefined();
  });

  it("민원 기록이 없으면 예전 요약 모양 그대로다", () => {
    const record = parseFieldRecords({ "id-1": { memo: "메모" } })["id-1"];
    expect(record).toEqual({
      visitDate: null,
      parkingCount: null,
      checkedCount: 0,
      photoCount: 0,
      memo: "메모",
      updatedAt: null,
    });
  });

  it("한 줄·짧은 표기·요약 문구·CSV 칸에 민원 기록을 반영한다", () => {
    const record: FieldRecordExport = {
      visitDate: "2026-12-19",
      parkingCount: null,
      checkedCount: 0,
      photoCount: 0,
      memo: null,
      updatedAt: null,
      complaintStatus: "completed",
      complaintRegNo: "1AA-2612-0278776",
      complaintDate: "2026-12-09",
    };
    expect(fieldRecordComplaintText(record)).toBe("처리완료 · 접수일 2026-12-09 · 접수번호 1AA-2612-0278776");
    expect(fieldRecordComplaintText({ ...record, complaintStatus: undefined })).toBeNull();
    expect(fieldRecordLine(record)).toContain("민원 처리완료 · 접수일 2026-12-09 · 접수번호 1AA-2612-0278776");
    expect(fieldRecordShortText(record)).toContain("민원 완료 12-09");
    expect(fieldRecordShortText({ ...record, complaintStatus: "submitted" })).toContain("민원 접수 12-09");
    expect(fieldRecordSummaryText([record])).toBe("현장 기록 1건 · 방문 1건 · 민원 접수 1건 · 처리완료 1건");
    expect(fieldRecordComplaintCells(record)).toEqual(["처리완료", "1AA-2612-0278776", "2026-12-09"]);
    expect(fieldRecordComplaintCells(null)).toEqual(FIELD_COMPLAINT_COLUMNS.map(() => ""));
    expect(fieldRecordCells(record)).toHaveLength(FIELD_RECORD_COLUMNS.length);
  });

  it("내보내기 요청 본문에 민원 기록이 사진 본문 없이 담긴다", () => {
    const notes: FieldNotes = {
      "id-1": note({
        complaintStatus: "submitted",
        complaintRegNo: "1AA-2612-0278776",
        complaintDate: "2026-12-19",
        photos: [photo("a.jpg")],
      }),
    };
    const body = exportRequestBody(notes, ["id-1"]);
    expect(body).not.toBeNull();
    const parsed = JSON.parse(body!) as { notes: Record<string, FieldRecordExport> };
    expect(parsed.notes["id-1"].complaintStatus).toBe("submitted");
    expect(parsed.notes["id-1"].complaintRegNo).toBe("1AA-2612-0278776");
    expect(parsed.notes["id-1"].complaintDate).toBe("2026-12-19");
    expect(body).not.toContain("data:image");
  });
});
