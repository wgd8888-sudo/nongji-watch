/**
 * 현장 확인 사진 첨부 — 검증·압축 유틸
 *
 * 후보 상세 드로어에서 현장 사진을 붙이면 `localStorage`(보통 5MB)에 `data:` URL로 함께 저장한다.
 * 서버 업로드·과금 없음. 그래서 다음을 지킨다.
 * - 후보당 최대 장수(`FIELD_PHOTO_MAX`)와 장당 크기 상한으로 저장 공간을 지킨다.
 * - 이미지 MIME 만 받고(HTML·SVG 등 실행 가능한 형식 차단), `data:image/...` 가 실제 이미지
 *   시그니처와 맞는지 확인해 손상·위조 문자열을 버린다.
 * - 브라우저에서 고른 파일은 Canvas 로 긴 변 `FIELD_PHOTO_MAX_SIDE`px·JPEG `quality` 로 줄여 저장한다.
 *
 * 이 파일은 두 부분으로 나뉜다.
 * - 순수 함수(검증·크기 계산·정규화): Node 단위 테스트(vitest)에서 그대로 검증한다.
 * - DOM 함수(`compressImageFile`): 브라우저에서만 동작하고, 실패는 사용자에게 보여 줄 문구로 돌려준다.
 */

/** 후보 1건에 붙일 수 있는 사진 최대 장수 */
export const FIELD_PHOTO_MAX = 4;
/** 압축 후 긴 변 최대 길이(px) */
export const FIELD_PHOTO_MAX_SIDE = 960;
/** 압축 JPEG 품질 */
export const FIELD_PHOTO_JPEG_QUALITY = 0.72;
/** 사진 파일 원본 크기 상한(byte) — 이보다 크면 브라우저에서 읽기 전에 안내한다 */
export const FIELD_PHOTO_FILE_MAX_BYTES = 20 * 1024 * 1024;
/** 장당 `data:` URL 최대 길이(문자) — 정상 960px JPEG(≈100~200KB)보다 넉넉하고 비정상 값은 막는다 */
export const FIELD_PHOTO_DATA_URL_MAX = 800_000;
/** 한 후보 사진 묶음의 `data:` URL 길이 합 상한(문자) */
export const FIELD_PHOTO_TOTAL_MAX = 2_600_000;
/** 사진 이름 최대 길이 */
export const FIELD_PHOTO_NAME_MAX = 120;
/** 사진 id 최대 길이 */
export const FIELD_PHOTO_ID_MAX = 60;

/** 저장을 허용하는 이미지 MIME (SVG·HTML 은 실행 가능성이 있어 제외) */
export const FIELD_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type FieldPhotoMime = (typeof FIELD_PHOTO_MIME_TYPES)[number];

/** 후보 1건에 붙인 현장 사진 */
export interface FieldPhoto {
  /** 사진 식별자 (같은 후보 안에서 중복 제거 기준) */
  id: string;
  /** 원본 파일명 (표시·인쇄용) */
  name: string;
  /** 리사이즈·압축된 `data:image/jpeg;base64,...` */
  dataUrl: string;
  /** 촬영 시각 ISO (파일 수정 시각 기준, 없으면 생략) */
  takenAt?: string;
}

/** `data:` URL 을 MIME 과 base64 본문으로 나눈다. 형식이 아니면 null */
export function parseImageDataUrl(
  value: unknown,
): { mime: FieldPhotoMime; base64: string } | null {
  if (typeof value !== "string") return null;
  const text = value;
  // 앞뒤 공백·줄바꿈이 섞인 값은 손상된 것으로 보고 받지 않는다.
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(text);
  if (!match) return null;
  const mime = match[1] as FieldPhotoMime;
  const base64 = match[2];
  if (base64.length < 16 || base64.length % 4 !== 0) return null;
  const sniffed = sniffImageMime(base64);
  if (!sniffed) return null;
  // 선언한 MIME 과 실제 시그니처가 다르면(위조·손상) 버린다.
  if (!mimeMatchesDeclared(sniffed, mime)) return null;
  return { mime, base64 };
}

/** base64 앞부분의 이미지 시그니처로 실제 형식을 판별한다. */
export function sniffImageMime(base64: string): FieldPhotoMime | null {
  if (typeof base64 !== "string" || base64.length < 8) return null;
  if (base64.startsWith("iVBORw0KGgo")) return "image/png";
  if (base64.startsWith("/9j/")) return "image/jpeg";
  if (base64.startsWith("UklGR")) return "image/webp";
  return null;
}

function mimeMatchesDeclared(sniffed: FieldPhotoMime, declared: FieldPhotoMime): boolean {
  // 선언한 MIME 과 실제 파일 시그니처가 같아야 통과시킨다(위조·손상 데이터 차단).
  return sniffed === declared;
}

/** `data:` URL 이 저장 가능한 이미지인지 */
export function isFieldPhotoDataUrl(value: unknown): boolean {
  return parseImageDataUrl(value) !== null;
}

/** base64 본문의 대략적인 디코드 크기(byte) */
export function estimatePhotoBytes(photo: Pick<FieldPhoto, "dataUrl">): number {
  const parsed = parseImageDataUrl(photo.dataUrl);
  if (!parsed) return 0;
  const padding = parsed.base64.endsWith("==") ? 2 : parsed.base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((parsed.base64.length * 3) / 4) - padding);
}

/**
 * 긴 변을 `maxSide`px 로 줄인 크기를 비율 유지로 계산한다.
 * 이미 충분히 작으면 원본 크기 그대로, 잘못된 값이면 null.
 */
export function fitPhotoSize(
  width: unknown,
  height: unknown,
  maxSide: number = FIELD_PHOTO_MAX_SIDE,
): { width: number; height: number } | null {
  if (typeof width !== "number" || typeof height !== "number") return null;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  if (width < 1 || height < 1) return null;
  const limit = Number.isFinite(maxSide) && maxSide >= 1 ? Math.floor(maxSide) : FIELD_PHOTO_MAX_SIDE;
  const longest = Math.max(width, height);
  if (longest <= limit) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const ratio = limit / longest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

/** 파일명을 표시·인쇄에 안전한 짧은 이름으로 정리한다. */
export function photoNameOf(value: unknown): string {
  if (typeof value !== "string") return "사진";
  const base = value.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    // 제어 문자·경로 구분자·인쇄를 깨뜨리는 문자 제거
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "")
    .trim();
  if (!cleaned) return "사진";
  return cleaned.length > FIELD_PHOTO_NAME_MAX ? cleaned.slice(0, FIELD_PHOTO_NAME_MAX) : cleaned;
}

/** 촬영 시각: 파싱 가능한 날짜 문자열만 ISO 로 정규화, 아니면 생략 */
export function photoTakenAtOf(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const time = Date.parse(value.trim());
  if (!Number.isFinite(time)) return undefined;
  // 1970 근처·먼 미래 값은 파일 메타데이터 오류로 본다.
  if (time < Date.UTC(1990, 0, 1) || time > Date.UTC(2100, 0, 1)) return undefined;
  return new Date(time).toISOString();
}

function photoIdOf(value: unknown, index: number): string {
  const fallback = `photo-${index + 1}`;
  if (typeof value !== "string") return fallback;
  const id = value.trim();
  if (!id || id.length > FIELD_PHOTO_ID_MAX) return fallback;
  return id;
}

/**
 * 저장된(또는 화면에서 들어온) 사진 1장을 안전하게 정규화한다.
 * 이미지가 아니거나 손상·위조된 `data:` URL, 너무 큰 값은 `null`(버린다).
 */
export function normalizeFieldPhoto(input: unknown, index = 0): FieldPhoto | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Partial<Record<keyof FieldPhoto, unknown>>;
  if (typeof raw.dataUrl !== "string") return null;
  const dataUrl = raw.dataUrl.trim();
  if (dataUrl.length > FIELD_PHOTO_DATA_URL_MAX) return null;
  if (!isFieldPhotoDataUrl(dataUrl)) return null;
  const photo: FieldPhoto = {
    id: photoIdOf(raw.id, index),
    name: photoNameOf(raw.name),
    dataUrl,
  };
  const takenAt = photoTakenAtOf(raw.takenAt);
  if (takenAt) photo.takenAt = takenAt;
  return photo;
}

/**
 * 사진 목록 정규화 — id 중복 제거(먼저 온 것 유지), 최대 장수 제한, 잘못된 항목 skip.
 */
export function normalizeFieldPhotos(input: unknown): FieldPhoto[] {
  if (!Array.isArray(input)) return [];
  const photos: FieldPhoto[] = [];
  const seen = new Set<string>();
  for (const value of input) {
    if (photos.length >= FIELD_PHOTO_MAX) break;
    const photo = normalizeFieldPhoto(value, photos.length);
    if (!photo) continue;
    if (seen.has(photo.id)) continue;
    seen.add(photo.id);
    photos.push(photo);
  }
  return photos;
}

/** 사진 묶음의 `data:` URL 길이 합 */
export function totalPhotoChars(photos: readonly FieldPhoto[]): number {
  return photos.reduce((sum, photo) => sum + (typeof photo.dataUrl === "string" ? photo.dataUrl.length : 0), 0);
}

export interface FieldPhotoAddResult {
  photos: FieldPhoto[];
  /** 첨부하지 못했을 때 사용자에게 보여 줄 문구 (성공이면 null) */
  error: string | null;
}

/**
 * 사진 1장을 목록에 더한다. 같은 `id` 면 교체, 최대 장수·용량을 넘으면 넣지 않고 안내 문구를 돌려준다.
 */
export function addFieldPhoto(
  photos: readonly FieldPhoto[],
  photo: FieldPhoto,
): FieldPhotoAddResult {
  const current = normalizeFieldPhotos(photos);
  const incoming = normalizeFieldPhoto(photo, current.length);
  if (!incoming) {
    return { photos: current, error: "이미지 파일이 아니거나 손상되어 첨부할 수 없습니다." };
  }
  const existingIndex = current.findIndex((item) => item.id === incoming.id);
  if (existingIndex >= 0) {
    const next = [...current];
    next[existingIndex] = incoming;
    return { photos: next, error: null };
  }
  if (current.length >= FIELD_PHOTO_MAX) {
    return {
      photos: current,
      error: `사진은 후보당 최대 ${FIELD_PHOTO_MAX}장까지 첨부할 수 있습니다.`,
    };
  }
  const next = [...current, incoming];
  if (totalPhotoChars(next) > FIELD_PHOTO_TOTAL_MAX) {
    return {
      photos: current,
      error: "사진 용량이 너무 큽니다. 장수를 줄이거나 더 작은 사진으로 다시 시도해 주세요.",
    };
  }
  return { photos: next, error: null };
}

/** 사진 1장을 목록에서 뺀다 (없는 id 면 그대로) */
export function removeFieldPhoto(photos: readonly FieldPhoto[], id: string): FieldPhoto[] {
  if (!id) return normalizeFieldPhotos(photos);
  return normalizeFieldPhotos(photos).filter((photo) => photo.id !== id);
}

/** 첨부 장수 표시 — `2/4장` */
export function fieldPhotoCountText(photos: readonly FieldPhoto[] | undefined | null): string {
  const count = Array.isArray(photos) ? photos.length : 0;
  return `${count}/${FIELD_PHOTO_MAX}장`;
}

/** 저장 실패 이유 */
export type FieldPhotoStorageFailure = "quota" | "unavailable" | "unknown";

/**
 * `localStorage` 쓰기 실패가 용량 초과인지 판별한다.
 * Chrome·Firefox 는 `QuotaExceededError`(code 22), Safari 는 `NS_ERROR_DOM_QUOTA_REACHED`(1014).
 */
export function isQuotaExceededError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; code?: unknown; message?: unknown };
  const name = typeof candidate.name === "string" ? candidate.name : "";
  if (name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED") return true;
  if (candidate.code === 22 || candidate.code === 1014) return true;
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";
  return message.includes("quota") || message.includes("exceeded");
}

/** 저장 실패 이유별 사용자 안내 문구 */
export function photoStorageErrorText(reason: FieldPhotoStorageFailure): string {
  if (reason === "quota") {
    return "저장 공간이 가득 차 사진을 저장할 수 없습니다. 사진 수를 줄이거나 기록을 백업한 뒤 이전 기록을 정리해 주세요.";
  }
  if (reason === "unavailable") {
    return "이 브라우저에서는 현장 기록을 저장할 수 없습니다(프라이빗 모드·저장 차단). 사진 저장도 함께 막힙니다.";
  }
  return "사진을 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.";
}

/** 압축 결과 (브라우저) */
export type FieldPhotoCompressResult =
  | { ok: true; photo: FieldPhoto }
  | { ok: false; error: string };

/**
 * 브라우저에서 고른 이미지 파일을 Canvas 로 리사이즈·JPEG 압축해 `FieldPhoto` 로 만든다.
 * 파일 형식·크기 검증은 여기서, 순수 계산은 위 함수들에서 한다.
 */
export async function compressImageFile(
  file: File,
  options: {
    maxSide?: number;
    quality?: number;
    id?: string;
    now?: string;
  } = {},
): Promise<FieldPhotoCompressResult> {
  if (!file) return { ok: false, error: "사진 파일을 읽지 못했습니다." };
  const mime = typeof file.type === "string" ? file.type.toLowerCase() : "";
  if (!mime.startsWith("image/")) {
    return { ok: false, error: "이미지 파일만 첨부할 수 있습니다." };
  }
  if (Number.isFinite(file.size) && file.size > FIELD_PHOTO_FILE_MAX_BYTES) {
    return { ok: false, error: "사진 파일이 너무 큽니다(20MB 이하). 다른 사진을 골라 주세요." };
  }
  if (typeof document === "undefined" || typeof Image === "undefined" || typeof URL === "undefined") {
    return { ok: false, error: "이 브라우저에서는 사진을 처리할 수 없습니다." };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(objectUrl);
    if (!image) {
      return { ok: false, error: "사진을 열지 못했습니다. 지원하지 않는 형식(예: HEIC)일 수 있습니다." };
    }
    const source = fitPhotoSize(image.naturalWidth || image.width, image.naturalHeight || image.height, options.maxSide);
    if (!source) return { ok: false, error: "사진 크기를 확인하지 못했습니다." };

    const canvas = document.createElement("canvas");
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext("2d");
    if (!context) return { ok: false, error: "이 브라우저에서는 사진을 변환할 수 없습니다." };
    context.drawImage(image, 0, 0, source.width, source.height);
    const dataUrl = canvas.toDataURL("image/jpeg", options.quality ?? FIELD_PHOTO_JPEG_QUALITY);
    if (!isFieldPhotoDataUrl(dataUrl)) {
      return { ok: false, error: "사진을 변환하지 못했습니다. 다른 사진으로 다시 시도해 주세요." };
    }
    const photo: FieldPhoto = {
      id: options.id ?? newPhotoId(),
      name: photoNameOf(file.name),
      dataUrl,
    };
    const takenAt = photoTakenAtOf(
      Number.isFinite(file.lastModified) ? new Date(file.lastModified).toISOString() : options.now,
    );
    if (takenAt) photo.takenAt = takenAt;
    const normalized = normalizeFieldPhoto(photo);
    if (!normalized) return { ok: false, error: "압축한 사진이 너무 커서 첨부할 수 없습니다." };
    return { ok: true, photo: normalized };
  } catch {
    return { ok: false, error: "사진을 처리하지 못했습니다. 다른 사진으로 다시 시도해 주세요." };
  } finally {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // 이미 해제된 URL 은 무시한다.
    }
  }
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    let settled = false;
    const finish = (value: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = src;
  });
}

/** 사진 id — 브라우저 난수, 없으면 시각+난수 */
export function newPhotoId(): string {
  try {
    const cryptoApi = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
    if (cryptoApi && typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();
  } catch {
    // 난수 API 가 막힌 브라우저는 아래로 넘어간다.
  }
  const random = Math.random().toString(36).slice(2, 8);
  return `photo-${Date.now().toString(36)}-${random}`;
}
