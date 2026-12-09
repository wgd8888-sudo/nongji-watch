import { describe, expect, it } from "vitest";
import {
  PHOTO_FAILURE_REASON_MAX,
  photoAttachPlan,
  photoBatchNotice,
  photoFailureReason,
  photoFailureText,
  photoFailuresText,
  photoProgressPercent,
  photoProgressText,
} from "../photo-batch";

describe("현장 사진 여러 장 첨부 — 진행률", () => {
  it("몇 장 중 몇 장째인지 보여 준다", () => {
    expect(photoProgressText(0, 5)).toBe("0/5장 처리 중…");
    expect(photoProgressText(2, 5)).toBe("2/5장 처리 중…");
    expect(photoProgressText(5, 5)).toBe("5/5장 처리 중…");
  });

  it("전체를 넘거나 잘못된 숫자는 안전하게 다룬다", () => {
    expect(photoProgressText(9, 5)).toBe("5/5장 처리 중…");
    expect(photoProgressText(-1, 5)).toBe("0/5장 처리 중…");
    expect(photoProgressText(1, 0)).toBe("");
    expect(photoProgressText(Number.NaN, Number.NaN)).toBe("");
  });

  it("진행 바 너비를 0~100 사이 정수로 준다", () => {
    expect(photoProgressPercent(0, 4)).toBe(0);
    expect(photoProgressPercent(1, 4)).toBe(25);
    expect(photoProgressPercent(3, 4)).toBe(75);
    expect(photoProgressPercent(9, 4)).toBe(100);
    expect(photoProgressPercent(1, 0)).toBe(0);
  });
});

describe("현장 사진 여러 장 첨부 — 실패 안내", () => {
  it("사유를 한 줄로 다듬고 길면 말줄임한다", () => {
    expect(photoFailureReason("  이미지 파일만   첨부할 수 있습니다.  ")).toBe("이미지 파일만 첨부할 수 있습니다");
    expect(photoFailureReason("")).toBe("이유를 확인하지 못했습니다");
    const long = photoFailureReason("가".repeat(200));
    expect(long).toHaveLength(PHOTO_FAILURE_REASON_MAX);
    expect(long.endsWith("…")).toBe(true);
  });

  it("파일 이름은 경로·제어 문자를 지우고 사유와 함께 보여 준다", () => {
    expect(photoFailureText({ name: "C:\\현장\\사진 3.heic", reason: "지원하지 않는 형식" })).toBe(
      "사진 3.heic — 지원하지 않는 형식",
    );
  });

  it("실패 목록은 2건까지 이름·사유를 적고 나머지는 ‘외 N장’으로 줄인다", () => {
    const failures = [
      { name: "a.heic", reason: "사진을 열지 못했습니다" },
      { name: "b.txt", reason: "이미지 파일만 첨부할 수 있습니다" },
      { name: "c.jpg", reason: "사진 파일이 너무 큽니다" },
    ];
    const text = photoFailuresText(failures);
    expect(text).toContain("a.heic — 사진을 열지 못했습니다");
    expect(text).toContain("b.txt — 이미지 파일만 첨부할 수 있습니다");
    expect(text).toContain("외 1장");
    expect(text).not.toContain("c.jpg");
    expect(photoFailuresText(failures, 3)).not.toContain("외");
    expect(photoFailuresText([])).toBe("");
  });

  it("남은 자리를 넘는 파일은 압축 전에 제외한다", () => {
    expect(photoAttachPlan(0, 2, 4)).toEqual({ accept: 2, reject: 0 });
    expect(photoAttachPlan(3, 5, 4)).toEqual({ accept: 1, reject: 4 });
    expect(photoAttachPlan(4, 2, 4)).toEqual({ accept: 0, reject: 2 });
    expect(photoAttachPlan(0, 0, 4)).toEqual({ accept: 0, reject: 0 });
    expect(photoAttachPlan(9, 3, 4)).toEqual({ accept: 0, reject: 3 });
  });
});

describe("현장 사진 여러 장 첨부 — 결과 요약", () => {
  const base = { added: 0, attempted: 0, failures: [], skipped: 0 } as const;

  it("전부 성공하면 첨부 장수만 알린다", () => {
    const notice = photoBatchNotice({ ...base, added: 3, attempted: 3 });
    expect(notice.tone).toBe("ok");
    expect(notice.text).toBe("3장 첨부 완료");
  });

  it("일부 실패는 성공 장수와 실패 파일·사유를 함께 보여 준다", () => {
    const notice = photoBatchNotice({
      ...base,
      added: 2,
      attempted: 3,
      failures: [{ name: "IMG_0042.heic", reason: "사진을 열지 못했습니다. 지원하지 않는 형식(예: HEIC)일 수 있습니다." }],
    });
    expect(notice.tone).toBe("warn");
    expect(notice.text).toContain("2장 첨부 완료");
    expect(notice.text).toContain("실패 1장 — IMG_0042.heic");
    expect(notice.text).toContain("지원하지 않는 형식");
  });

  it("전부 실패하면 실패만 분명히 알린다", () => {
    const notice = photoBatchNotice({
      ...base,
      attempted: 2,
      failures: [
        { name: "a.txt", reason: "이미지 파일만 첨부할 수 있습니다." },
        { name: "b.heic", reason: "사진을 열지 못했습니다." },
      ],
    });
    expect(notice.tone).toBe("error");
    expect(notice.text.startsWith("사진을 첨부하지 못했습니다")).toBe(true);
    expect(notice.text).toContain("a.txt");
    expect(notice.text).toContain("b.heic");
  });

  it("자리 부족과 저장 공간 부족을 구분해 알린다", () => {
    const slots = photoBatchNotice({ ...base, added: 1, attempted: 1, skipped: 2 });
    expect(slots.tone).toBe("warn");
    expect(slots.text).toContain("자리 부족으로 2장 제외(최대 4장)");

    const onlySlots = photoBatchNotice({ ...base, skipped: 3 });
    expect(onlySlots.text).toContain("후보당 최대 4장까지");

    const storage = photoBatchNotice({ ...base, added: 1, attempted: 2, skipped: 2, skipReason: "storage" });
    expect(storage.text).toContain("저장 공간이 가득 차 2장은 넣지 못했습니다");
    expect(storage.text).not.toContain("자리 부족");
  });
});
