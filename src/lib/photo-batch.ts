import { FIELD_PHOTO_MAX, photoNameOf } from "./field-photos";

/**
 * 현장 사진 여러 장을 한꺼번에 붙일 때의 진행률·결과 안내 문구 모음(순수 함수).
 *
 * 드로어의 `📷 사진 추가`는 여러 장을 한 번에 고를 수 있는데, 장마다 압축(Canvas)과
 * `localStorage` 저장이 따로 일어난다. 그래서 “몇 장 중 몇 장째인지”와
 * “어떤 파일이 왜 빠졌는지”가 사용자에게 보여야 한다.
 * 압축·저장은 브라우저(DOM)에서 하고, 문구 계산만 여기서 한다(단위 테스트 가능).
 */

export interface PhotoBatchFailure {
  /** 실패한 파일 이름(표시용으로 정리된 이름) */
  name: string;
  /** 실패 사유 — `compressImageFile`·`addFieldPhoto`·저장 실패 안내 문구 */
  reason: string;
}

export type PhotoBatchTone = "ok" | "warn" | "error";

export interface PhotoBatchNotice {
  tone: PhotoBatchTone;
  text: string;
}

/** 실패 목록에 이름을 몇 개까지 그대로 적을지 */
export const PHOTO_FAILURE_SHOWN_MAX = 2;
/** 실패 사유 문구 최대 길이(넘으면 말줄임) */
export const PHOTO_FAILURE_REASON_MAX = 60;

function clampCount(value: number, max: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(Math.floor(value), max);
}

/** 진행 문구 — `2/5장 처리 중…` (처리 수는 전체를 넘지 않게 자른다) */
export function photoProgressText(done: number, total: number): string {
  const totalSafe = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  if (totalSafe === 0) return "";
  return `${clampCount(done, totalSafe)}/${totalSafe}장 처리 중…`;
}

/** 진행 바 너비(%) — 0~100 정수 */
export function photoProgressPercent(done: number, total: number): number {
  const totalSafe = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  if (totalSafe === 0) return 0;
  return Math.round((clampCount(done, totalSafe) / totalSafe) * 100);
}

/** 실패 사유를 한 줄로 다듬는다(공백 정리·끝 마침표 제거·말줄임) */
export function photoFailureReason(reason: string): string {
  const text = (typeof reason === "string" ? reason : "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
  if (!text) return "이유를 확인하지 못했습니다";
  return text.length > PHOTO_FAILURE_REASON_MAX ? `${text.slice(0, PHOTO_FAILURE_REASON_MAX - 1)}…` : text;
}

/** 파일 이름을 안전한 표시용 이름으로 (경로·제어 문자 제거) */
export function photoFailureName(name: string): string {
  return photoNameOf(name);
}

/** 실패 1건 문구 — `사진1.heic — 지원하지 않는 형식…` */
export function photoFailureText(failure: PhotoBatchFailure): string {
  return `${photoFailureName(failure.name)} — ${photoFailureReason(failure.reason)}`;
}

/** 실패 목록 문구 — 최대 `max`건까지 이름·사유, 나머지는 `외 N장` */
export function photoFailuresText(
  failures: readonly PhotoBatchFailure[],
  max: number = PHOTO_FAILURE_SHOWN_MAX,
): string {
  const list = Array.isArray(failures) ? failures.filter(Boolean) : [];
  if (list.length === 0) return "";
  const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : PHOTO_FAILURE_SHOWN_MAX;
  const shown = list.slice(0, limit).map(photoFailureText).join(" · ");
  const rest = list.length - Math.min(list.length, limit);
  return rest > 0 ? `${shown} 외 ${rest}장` : shown;
}

/** 자리(최대 장수) 계산 — 고른 파일 중 몇 장을 시도하고 몇 장을 처음부터 제외하는지 */
export function photoAttachPlan(
  existingCount: number,
  incomingCount: number,
  max: number = FIELD_PHOTO_MAX,
): { accept: number; reject: number } {
  const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : FIELD_PHOTO_MAX;
  const existing = clampCount(existingCount, limit);
  const incoming = Number.isFinite(incomingCount) && incomingCount > 0 ? Math.floor(incomingCount) : 0;
  const slots = Math.max(0, limit - existing);
  const accept = Math.min(incoming, slots);
  return { accept, reject: incoming - accept };
}

export interface PhotoBatchResultInput {
  /** 저장까지 성공해 실제로 붙은 장수 */
  added: number;
  /** 압축을 시도한 파일 수 (자리 부족으로 건너뛴 파일 제외) */
  attempted: number;
  failures: readonly PhotoBatchFailure[];
  /** 자리 부족·저장 공간 초과로 시도하지 못한 파일 수 */
  skipped: number;
  /** 건너뛴 이유 (기본: 자리 부족) */
  skipReason?: "slots" | "storage";
  /** 후보당 최대 장수(문구용) */
  maxPerCandidate?: number;
}

/**
 * 여러 장 첨부 결과를 한 줄로 요약한다.
 * - 전부 성공: `3장 첨부 완료`
 * - 일부 실패: `2장 첨부 완료 · 실패 1장 — 사진3.heic — 지원하지 않는 형식…`
 * - 전부 실패: `사진을 첨부하지 못했습니다 — …`
 * - 자리 부족: `· 자리 부족으로 2장 제외(최대 4장)`
 */
export function photoBatchNotice(input: PhotoBatchResultInput): PhotoBatchNotice {
  const max =
    Number.isFinite(input.maxPerCandidate) && (input.maxPerCandidate as number) > 0
      ? Math.floor(input.maxPerCandidate as number)
      : FIELD_PHOTO_MAX;
  const added = Number.isFinite(input.added) && input.added > 0 ? Math.floor(input.added) : 0;
  const skipped = Number.isFinite(input.skipped) && input.skipped > 0 ? Math.floor(input.skipped) : 0;
  const failures = Array.isArray(input.failures) ? input.failures.filter(Boolean) : [];
  const failureText = photoFailuresText(failures);
  const storageSkip = input.skipReason === "storage";
  const skippedText = skipped > 0
    ? storageSkip
      ? `저장 공간이 가득 차 ${skipped}장은 넣지 못했습니다`
      : `자리 부족으로 ${skipped}장 제외(최대 ${max}장)`
    : "";

  if (added > 0) {
    const parts = [`${added}장 첨부 완료`];
    if (failures.length > 0) parts.push(`실패 ${failures.length}장 — ${failureText}`);
    if (skippedText) parts.push(skippedText);
    return { tone: failures.length > 0 || skipped > 0 ? "warn" : "ok", text: parts.join(" · ") };
  }

  if (failures.length === 0 && skipped > 0) {
    return {
      tone: "warn",
      text: storageSkip
        ? `저장 공간이 가득 차 사진 ${skipped}장을 넣지 못했습니다. 기록을 백업한 뒤 정리해 주세요.`
        : `사진은 후보당 최대 ${max}장까지 첨부할 수 있습니다 — ${skipped}장은 넣지 못했습니다.`,
    };
  }

  if (failures.length === 0) {
    return { tone: "warn", text: "고른 사진이 없어 첨부하지 않았습니다." };
  }

  const prefix = skipped > 0 ? `사진을 첨부하지 못했습니다 · ${skippedText}` : "사진을 첨부하지 못했습니다";
  return { tone: "error", text: `${prefix} — ${failureText}` };
}
