import { describe, expect, it } from "vitest";
import {
  addFieldPhoto,
  compressImageFile,
  estimatePhotoBytes,
  FIELD_PHOTO_DATA_URL_MAX,
  FIELD_PHOTO_MAX,
  FIELD_PHOTO_MAX_SIDE,
  FIELD_PHOTO_TOTAL_MAX,
  fieldPhotoCountText,
  fitPhotoSize,
  isFieldPhotoDataUrl,
  isQuotaExceededError,
  newPhotoId,
  normalizeFieldPhoto,
  normalizeFieldPhotos,
  parseImageDataUrl,
  photoNameOf,
  photoStorageErrorText,
  photoTakenAtOf,
  removeFieldPhoto,
  sniffImageMime,
  totalPhotoChars,
  type FieldPhoto,
} from "../field-photos";

/** 1×1 투명 PNG (실제 파일 base64) */
const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PNG_URL = `data:image/png;base64,${PNG_1PX}`;
/** 시그니처만 유효한 최소 JPEG 문자열 (테스트용) */
const JPEG_B64 = `/9j/${"A".repeat(16)}`;
const JPEG_URL = `data:image/jpeg;base64,${JPEG_B64}`;
const WEBP_B64 = `UklGR${"A".repeat(19)}`;
const WEBP_URL = `data:image/webp;base64,${WEBP_B64}`;

function photo(overrides: Partial<FieldPhoto> = {}): FieldPhoto {
  return {
    id: "photo-1",
    name: "현장1.jpg",
    dataUrl: JPEG_URL,
    ...overrides,
  };
}

/** 장당 상한 아래지만 합계 상한을 넘기는 긴 data URL */
function bigPhoto(index: number): FieldPhoto {
  const base64 = `/9j/${"A".repeat(699_996)}`;
  return { id: `big-${index}`, name: `big-${index}.jpg`, dataUrl: `data:image/jpeg;base64,${base64}` };
}

describe("현장 사진 — data URL 검증", () => {
  it("JPEG·PNG·WebP 만 받고 MIME 과 실제 시그니처가 같아야 통과", () => {
    expect(parseImageDataUrl(JPEG_URL)).toEqual({ mime: "image/jpeg", base64: JPEG_B64 });
    expect(parseImageDataUrl(PNG_URL)?.mime).toBe("image/png");
    expect(parseImageDataUrl(WEBP_URL)?.mime).toBe("image/webp");
    expect(isFieldPhotoDataUrl(PNG_URL)).toBe(true);

    // 선언과 실제가 다른 경우(위조·손상)
    expect(isFieldPhotoDataUrl(`data:image/jpeg;base64,${PNG_1PX}`)).toBe(false);
    expect(isFieldPhotoDataUrl(`data:image/png;base64,${JPEG_B64}`)).toBe(false);
  });

  it("실행 가능한 형식·형식이 깨진 문자열은 거부", () => {
    for (const value of [
      "data:text/html;base64,PGh0bWw+",
      "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
      "data:image/jpeg;base64,",
      `data:image/jpeg;base64,${JPEG_B64}\n`,
      `data:image/jpeg,${JPEG_B64}`,
      "data:image/jpeg;base64,!!!",
      "https://example.com/photo.jpg",
      "",
      null,
      undefined,
      42,
    ]) {
      expect(parseImageDataUrl(value)).toBeNull();
      expect(isFieldPhotoDataUrl(value)).toBe(false);
    }
    expect(sniffImageMime("AAAA")).toBeNull();
  });

  it("base64 대략 크기를 계산한다", () => {
    expect(estimatePhotoBytes({ dataUrl: JPEG_URL })).toBeGreaterThan(0);
    expect(estimatePhotoBytes({ dataUrl: JPEG_URL })).toBe(
      Math.floor((JPEG_B64.length * 3) / 4),
    );
    expect(estimatePhotoBytes({ dataUrl: "nope" })).toBe(0);
  });
});

describe("현장 사진 — 크기 계산", () => {
  it("긴 변을 최대 960px 로 비율 유지 축소", () => {
    expect(FIELD_PHOTO_MAX_SIDE).toBe(960);
    expect(fitPhotoSize(4000, 3000)).toEqual({ width: 960, height: 720 });
    expect(fitPhotoSize(3000, 4000)).toEqual({ width: 720, height: 960 });
    expect(fitPhotoSize(1920, 1080)).toEqual({ width: 960, height: 540 });
    expect(fitPhotoSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitPhotoSize(1, 5000)).toEqual({ width: 1, height: 960 });
  });

  it("잘못된 크기는 null, 잘못된 maxSide 는 기본값", () => {
    expect(fitPhotoSize(0, 100)).toBeNull();
    expect(fitPhotoSize(-5, 100)).toBeNull();
    expect(fitPhotoSize(Number.NaN, 100)).toBeNull();
    expect(fitPhotoSize("100", 100)).toBeNull();
    expect(fitPhotoSize(2000, 1000, 0)).toEqual({ width: 960, height: 480 });
  });
});

describe("현장 사진 — 값 정규화", () => {
  it("파일명은 경로·제어문자를 지우고 빈 값은 '사진'", () => {
    expect(photoNameOf("C:\\fakepath\\현장 1.jpg")).toBe("현장 1.jpg");
    expect(photoNameOf("/tmp/a\u0000b.png")).toBe("ab.png");
    expect(photoNameOf("")).toBe("사진");
    expect(photoNameOf(null)).toBe("사진");
    expect(photoNameOf("가".repeat(300)).length).toBe(120);
  });

  it("촬영 시각은 ISO 로 정규화하고 이상한 값은 버린다", () => {
    expect(photoTakenAtOf("2026-12-08T01:02:03.000Z")).toBe("2026-12-08T01:02:03.000Z");
    expect(photoTakenAtOf("2026-12-08")).toBe("2026-12-08T00:00:00.000Z");
    expect(photoTakenAtOf("언젠가")).toBeUndefined();
    expect(photoTakenAtOf("1970-01-01T00:00:00.000Z")).toBeUndefined();
    expect(photoTakenAtOf("2199-01-01T00:00:00.000Z")).toBeUndefined();
    expect(photoTakenAtOf(undefined)).toBeUndefined();
  });

  it("사진 1장 정규화 — id 가 없으면 순번 id, 손상·과대 값은 버린다", () => {
    const photoA = normalizeFieldPhoto({ name: "a.jpg", dataUrl: JPEG_URL, takenAt: "2026-12-08" }, 2);
    expect(photoA).toEqual({
      id: "photo-3",
      name: "a.jpg",
      dataUrl: JPEG_URL,
      takenAt: "2026-12-08T00:00:00.000Z",
    });
    expect(normalizeFieldPhoto({ name: "a.jpg", dataUrl: "data:image/jpeg;base64,@@@" })).toBeNull();
    expect(normalizeFieldPhoto({ name: "a.jpg" })).toBeNull();
    expect(normalizeFieldPhoto("문자열")).toBeNull();
    const oversized = `data:image/jpeg;base64,${"A".repeat(FIELD_PHOTO_DATA_URL_MAX)}`;
    expect(normalizeFieldPhoto({ dataUrl: oversized })).toBeNull();
  });

  it("목록 정규화 — id 중복 제거, 최대 장수 제한, 잘못된 항목 버림", () => {
    const list = normalizeFieldPhotos([
      photo({ id: "a" }),
      photo({ id: "a", name: "중복.jpg" }),
      photo({ id: "b", dataUrl: PNG_URL }),
      { id: "broken", dataUrl: "data:image/jpeg;base64,!!!" },
      photo({ id: "c" }),
      photo({ id: "d" }),
      photo({ id: "e" }),
    ]);
    expect(list.map((item) => item.id)).toEqual(["a", "b", "c", "d"]);
    expect(list[0].name).toBe("현장1.jpg");
    expect(normalizeFieldPhotos("[]")).toEqual([]);
    expect(normalizeFieldPhotos(null)).toEqual([]);
  });
});

describe("현장 사진 — 첨부·삭제", () => {
  it("사진을 더하고 같은 id 는 교체한다", () => {
    const first = addFieldPhoto([], photo({ id: "a" }));
    expect(first.error).toBeNull();
    expect(first.photos).toHaveLength(1);
    const replaced = addFieldPhoto(first.photos, photo({ id: "a", name: "다시.jpg" }));
    expect(replaced.photos).toHaveLength(1);
    expect(replaced.photos[0].name).toBe("다시.jpg");
  });

  it("최대 장수를 넘으면 넣지 않고 안내 문구를 돌려준다", () => {
    const photos = [photo({ id: "1" }), photo({ id: "2" }), photo({ id: "3" }), photo({ id: "4" })];
    expect(FIELD_PHOTO_MAX).toBe(4);
    const result = addFieldPhoto(photos, photo({ id: "5" }));
    expect(result.photos).toHaveLength(4);
    expect(result.error).toContain("최대 4장");
  });

  it("손상된 사진·합계 용량 초과는 거부한다", () => {
    const broken = addFieldPhoto([], { ...photo({ id: "x" }), dataUrl: "data:image/jpeg;base64,@@@" });
    expect(broken.photos).toHaveLength(0);
    expect(broken.error).toContain("이미지 파일");

    let photos: FieldPhoto[] = [];
    for (let index = 0; index < 3; index += 1) {
      const result = addFieldPhoto(photos, bigPhoto(index));
      expect(result.error).toBeNull();
      photos = result.photos;
    }
    const totalBefore = totalPhotoChars(photos);
    expect(totalBefore).toBeLessThan(FIELD_PHOTO_TOTAL_MAX);
    const rejected = addFieldPhoto(photos, bigPhoto(3));
    expect(rejected.error).toContain("용량");
    expect(totalPhotoChars(rejected.photos)).toBe(totalBefore);
  });

  it("사진 삭제·장수 표시", () => {
    const photos = [photo({ id: "a" }), photo({ id: "b" })];
    expect(removeFieldPhoto(photos, "a").map((item) => item.id)).toEqual(["b"]);
    expect(removeFieldPhoto(photos, "없음")).toHaveLength(2);
    expect(removeFieldPhoto(photos, "")).toHaveLength(2);
    expect(fieldPhotoCountText(photos)).toBe("2/4장");
    expect(fieldPhotoCountText([])).toBe("0/4장");
    expect(fieldPhotoCountText(undefined)).toBe("0/4장");
  });

  it("사진 id 는 매번 다르다", () => {
    expect(newPhotoId()).not.toBe(newPhotoId());
  });
});

describe("현장 사진 — 저장 실패 판별", () => {
  it("용량 초과 오류를 브라우저별로 알아본다", () => {
    expect(isQuotaExceededError({ name: "QuotaExceededError" })).toBe(true);
    expect(isQuotaExceededError({ name: "NS_ERROR_DOM_QUOTA_REACHED" })).toBe(true);
    expect(isQuotaExceededError({ code: 22 })).toBe(true);
    expect(isQuotaExceededError({ code: 1014 })).toBe(true);
    expect(isQuotaExceededError(new Error("The quota has been exceeded"))).toBe(true);
    expect(isQuotaExceededError(new Error("blocked"))).toBe(false);
    expect(isQuotaExceededError(null)).toBe(false);
    expect(isQuotaExceededError("QuotaExceededError")).toBe(false);
  });

  it("이유별 안내 문구", () => {
    expect(photoStorageErrorText("quota")).toContain("저장 공간이 가득");
    expect(photoStorageErrorText("quota")).toContain("사진을 저장할 수 없습니다");
    expect(photoStorageErrorText("unavailable")).toContain("프라이빗");
    expect(photoStorageErrorText("unknown")).toContain("저장하지 못했습니다");
  });

  it("파일 검증 — 이미지가 아니거나 너무 큰 파일은 브라우저 처리 전에 막는다", async () => {
    expect((await compressImageFile(new File(["text"], "a.txt", { type: "text/plain" }))).ok).toBe(
      false,
    );
    const huge = new File(["x"], "big.jpg", { type: "image/jpeg" });
    Object.defineProperty(huge, "size", { value: 21 * 1024 * 1024 });
    const hugeResult = await compressImageFile(huge);
    expect(hugeResult.ok).toBe(false);
    if (!hugeResult.ok) expect(hugeResult.error).toContain("너무 큽니다");

    // Node(vitest)에는 document 가 없어 실제 압축은 하지 않고 안내 문구를 돌려준다.
    const nodeResult = await compressImageFile(new File(["x"], "a.jpg", { type: "image/jpeg" }));
    expect(nodeResult.ok).toBe(false);
    if (!nodeResult.ok) expect(nodeResult.error).toContain("브라우저");
  });
});

