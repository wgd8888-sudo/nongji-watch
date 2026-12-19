import { describe, expect, it } from "vitest";
import {
  fieldProgressLabel,
  fieldProgressOf,
  fieldProgressText,
  visitBadgeOf,
} from "../field-progress";
import { emptyFieldNote, type FieldNote, type FieldNotes } from "../field-notes";
import type { FieldPhoto } from "../field-photos";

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

describe("현장 방문 배지", () => {
  it("기록이 없으면 배지를 그리지 않는다", () => {
    expect(visitBadgeOf(null)).toBeNull();
    expect(visitBadgeOf(undefined)).toBeNull();
    expect(visitBadgeOf(emptyFieldNote())).toBeNull();
  });

  it("방문일·체크·사진을 모두 남기면 방문완료 배지가 된다", () => {
    const badge = visitBadgeOf(
      note({
        checkedKeys: ["a", "b", "c", "d", "e"],
        visitDate: "2026-12-04",
        photos: [photo("a.jpg"), photo("b.jpg")],
        updatedAt: "2026-12-04T05:00:00.000Z",
      }),
    );
    expect(badge).not.toBeNull();
    expect(badge?.text).toBe("방문완료 2026-12-04 · 체크 5/17 · 사진 2장");
    expect(badge?.short).toBe("방문 12-04 · 5/17 · 📷2");
    expect(badge?.tone).toBe("visited");
    expect(badge?.title).toContain("이 브라우저에만 저장");
  });

  it("체크만 한 기록은 방문으로 세지 않고 체크 배지로만 보여 준다", () => {
    const badge = visitBadgeOf(note({ checkedKeys: ["a", "b", "c"] }));
    expect(badge?.text).toBe("체크 3/17");
    expect(badge?.short).toBe("3/17");
    expect(badge?.tone).toBe("checked");
  });

  it("방문일이 없이 주차 대수만 남겨도 방문 기록으로 표시하고 날짜를 지어내지 않는다", () => {
    const badge = visitBadgeOf(note({ parkingCount: "6" }));
    expect(badge?.text).toBe("방문 기록");
    expect(badge?.short).toBe("방문");
    expect(badge?.tone).toBe("visited");
    expect(badge?.text).not.toContain("2026");
  });

  it("메모만 남긴 기록도 방문 기록으로 센다", () => {
    const badge = visitBadgeOf(note({ memo: "성토 흔적 있음" }));
    expect(badge?.tone).toBe("visited");
    expect(badge?.text).toBe("방문 기록");
  });

  it("사진만 있어도 방문 기록이고 장수를 붙인다", () => {
    const badge = visitBadgeOf(note({ photos: [photo("현장1.jpg")] }));
    expect(badge?.text).toBe("방문 기록 · 사진 1장");
    expect(badge?.short).toBe("방문 · 📷1");
  });

  it("방문일·체크·사진이 함께 있으면 방문일 → 체크 → 사진 순서로 적는다", () => {
    const badge = visitBadgeOf(
      note({ checkedKeys: ["a"], visitDate: "2026-12-09", photos: [photo("a.jpg")] }),
    );
    expect(badge?.text).toBe("방문완료 2026-12-09 · 체크 1/17 · 사진 1장");
  });

  it("체크리스트 항목 수가 다르면 그 수를 그대로 쓴다", () => {
    const badge = visitBadgeOf(note({ checkedKeys: ["a", "b"], visitDate: "2026-12-09" }), 10);
    expect(badge?.text).toBe("방문완료 2026-12-09 · 체크 2/10");
  });

  it("항목 수가 0·NaN이면 기본 17항목으로 돌아간다", () => {
    expect(visitBadgeOf(note({ checkedKeys: ["a"] }), 0)?.text).toBe("체크 1/17");
    expect(visitBadgeOf(note({ checkedKeys: ["a"] }), Number.NaN)?.text).toBe("체크 1/17");
  });

  it("방문일 형식이 다르면 좁은 표기에서 그대로 보여 준다", () => {
    const badge = visitBadgeOf(note({ visitDate: "2026-12-04", checkedKeys: ["a"] }));
    expect(badge?.short).toContain("12-04");
    expect(badge?.title).toContain("방문 2026-12-04");
  });
});

describe("현장 확인 진행률", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];

  it("목록 기준으로 방문·기록·체크·사진을 센다", () => {
    const notes: FieldNotes = {
      a: note({ visitDate: "2026-12-04", checkedKeys: ["a", "b"], photos: [photo("1.jpg")] }),
      b: note({ checkedKeys: ["a"] }),
      c: note({ parkingCount: "3" }),
    };
    const progress = fieldProgressOf(list, notes);
    expect(progress.total).toBe(4);
    expect(progress.recorded).toBe(3);
    expect(progress.visited).toBe(2);
    expect(progress.photos).toBe(1);
    expect(progress.checkedItems).toBe(3);
    expect(progress.checkedSlots).toBe(68);
    expect(progress.percent).toBe(50);
  });

  it("목록에 없는 후보의 기록은 세지 않는다", () => {
    const notes: FieldNotes = { z: note({ visitDate: "2026-12-04" }) };
    const progress = fieldProgressOf(list, notes);
    expect(progress.total).toBe(4);
    expect(progress.recorded).toBe(0);
    expect(progress.visited).toBe(0);
    expect(progress.percent).toBe(0);
  });

  it("후보가 없으면 진행률 0이고 요약 문구도 없다", () => {
    const progress = fieldProgressOf([], {});
    expect(progress).toMatchObject({ total: 0, recorded: 0, visited: 0, photos: 0, percent: 0 });
    expect(fieldProgressText(progress)).toBeNull();
    expect(fieldProgressLabel(progress)).toBe("현장 확인 기록 없음");
  });

  it("진행 요약 한 줄에 방문·체크만·사진을 담는다", () => {
    const progress = fieldProgressOf(list, {
      a: note({ visitDate: "2026-12-04", photos: [photo("1.jpg"), photo("2.jpg")] }),
      b: note({ checkedKeys: ["a"] }),
    });
    expect(fieldProgressText(progress)).toBe("현장 확인 1/4건 (25%) · 체크만 1건 · 사진 2장");
  });

  it("기록이 하나도 없으면 기록 없음을 적는다", () => {
    expect(fieldProgressText(fieldProgressOf(list, {}))).toBe("현장 확인 0/4건 (0%) · 기록 없음");
  });

  it("비율은 반올림하고 100%를 넘지 않는다", () => {
    const three = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const progress = fieldProgressOf(three, {
      a: note({ visitDate: "2026-12-04" }),
      b: note({ visitDate: "2026-12-05" }),
    });
    expect(progress.percent).toBe(67);
    expect(fieldProgressLabel(progress)).toBe("현장 확인 2/3건, 67퍼센트");
  });

  it("항목 수를 넘기면 체크 가능 항목 수도 함께 바뀐다", () => {
    const progress = fieldProgressOf(list, { a: note({ checkedKeys: ["a"] }) }, 10);
    expect(progress.checkedSlots).toBe(40);
  });
});

describe("현장 확인 진행률 — 민원 접수 추적", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];

  it("민원 기록만 있는 후보는 배지에 민원 상태를 보여 주고 tone은 complaint다", () => {
    const badge = visitBadgeOf(
      note({ complaintStatus: "submitted", complaintDate: "2026-12-19", complaintRegNo: "1AA-2612-0278776" }),
    );
    expect(badge).not.toBeNull();
    expect(badge?.text).toBe("민원 접수완료 2026-12-19");
    expect(badge?.short).toBe("민원 접수 12-19");
    expect(badge?.tone).toBe("complaint");
    expect(badge?.title).toContain("1AA-2612-0278776");
  });

  it("방문 기록과 민원 기록이 함께 있으면 둘 다 배지에 적는다", () => {
    const badge = visitBadgeOf(
      note({
        visitDate: "2026-12-19",
        checkedKeys: ["a"],
        complaintStatus: "completed",
        complaintDate: "2026-12-09",
      }),
    );
    expect(badge?.text).toBe("방문완료 2026-12-19 · 체크 1/17 · 민원 처리완료 2026-12-09");
    expect(badge?.short).toBe("방문 12-19 · 1/17 · 민원 완료 12-09");
    expect(badge?.tone).toBe("visited");
  });

  it("진행률은 민원 접수·처리완료를 따로 세고 기록 건수에 포함한다", () => {
    const progress = fieldProgressOf(list, {
      a: note({ complaintStatus: "submitted", complaintDate: "2026-12-19" }),
      b: note({ complaintStatus: "completed", complaintDate: "2026-12-09" }),
      c: note({ visitDate: "2026-12-04" }),
    });
    expect(progress.recorded).toBe(3);
    expect(progress.visited).toBe(1);
    expect(progress.complaints).toBe(2);
    expect(progress.complaintCompleted).toBe(1);
    expect(fieldProgressText(progress)).toBe("현장 확인 1/4건 (25%) · 민원 접수 2건 · 처리완료 1건");
  });

  it("체크만 있는 기록과 민원 기록은 체크만 건수에서 따로 센다", () => {
    const progress = fieldProgressOf(list, {
      a: note({ complaintStatus: "submitted", complaintDate: "2026-12-19" }),
      b: note({ visitDate: "2026-12-04" }),
      c: note({ checkedKeys: ["a"] }),
    });
    expect(progress.recorded).toBe(3);
    expect(progress.visited).toBe(1);
    expect(progress.complaints).toBe(1);
    expect(fieldProgressText(progress)).toBe("현장 확인 1/4건 (25%) · 체크만 1건 · 민원 접수 1건");
  });

  it("민원 기록만 있고 방문·체크가 없으면 기록 없음 대신 민원 접수만 적는다", () => {
    const progress = fieldProgressOf(list, {
      a: note({ complaintStatus: "submitted", complaintDate: "2026-12-19" }),
    });
    expect(progress.recorded).toBe(1);
    expect(progress.visited).toBe(0);
    expect(fieldProgressText(progress)).toBe("현장 확인 0/4건 (0%) · 민원 접수 1건");
  });

  it("민원 기록이 없으면 진행 요약 문구가 예전과 같다", () => {
    const progress = fieldProgressOf(list, { a: note({ visitDate: "2026-12-04" }) });
    expect(fieldProgressText(progress)).toBe("현장 확인 1/4건 (25%)");
    expect(progress.complaints).toBe(0);
    expect(progress.complaintCompleted).toBe(0);
  });
});
