/**
 * 내보내기 요청 (화면 → `/api/export`)
 *
 * 현장 기록은 브라우저(`localStorage`)에만 있으므로, 내려받을 때만 **요약**을 본문에 담아 보낸다.
 * - 기록이 없으면 지금까지처럼 `GET`으로 받는다(기존 서버 API·캐시 동작 그대로).
 * - 기록이 있으면 `POST`로 보내 서버가 CSV 칸·Markdown 블록에 함께 담게 한다.
 * - `POST`를 받지 못하는 배포(옛 버전·프록시 차단)면 조용히 `GET`으로 다시 받는다 — 현장 기록만 빠지고 파일은 받는다.
 * - 사진 본문(data URL)은 보내지 않는다(장수만).
 */

import { fieldRecordsFor } from "./field-export";
import type { FieldNotes } from "./field-notes";

export type ExportFormat = "csv" | "md";

export interface ExportResult {
  response: Response;
  /** 현장 기록이 함께 담겼는가 (false면 서버 기본 형식) */
  withFieldNotes: boolean;
}

/** 요청 본문 — 담을 현장 기록이 없으면 null(= GET) */
export function exportRequestBody(notes: FieldNotes | null | undefined, ids?: readonly string[] | null): string | null {
  if (!notes) return null;
  const records = fieldRecordsFor(notes, ids);
  if (Object.keys(records).length === 0) return null;
  return JSON.stringify({ notes: records });
}

/** `/api/export?format=csv&...` (기존 링크 형식과 같다) */
export function exportUrlOf(format: ExportFormat, queryString?: string | null): string {
  const query = (queryString ?? "").replace(/^&+/, "");
  return `/api/export?format=${format}${query ? `&${query}` : ""}`;
}

/**
 * 내보내기 응답을 받는다. 현장 기록이 있으면 먼저 POST를 시도하고, 실패하면 GET으로 재시도한다.
 */
export async function requestExport(
  format: ExportFormat,
  queryString: string,
  options: { notes?: FieldNotes | null; ids?: readonly string[] | null } = {},
): Promise<ExportResult> {
  const url = exportUrlOf(format, queryString);
  const body = exportRequestBody(options.notes, options.ids);
  if (body) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        cache: "no-store",
      });
      if (response.ok) return { response, withFieldNotes: true };
    } catch {
      // 네트워크·프록시 문제면 아래 GET으로 다시 받는다.
    }
  }
  return { response: await fetch(url, { cache: "no-store" }), withFieldNotes: false };
}

/** 응답 헤더의 파일 이름 (`filename*=UTF-8''…`), 없으면 기본 이름 */
export function exportFileNameOf(response: Response, format: ExportFormat): string {
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = /filename\*=UTF-8''([^;]+)/.exec(disposition);
  if (match) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      // 깨진 인코딩이면 기본 이름을 쓴다.
    }
  }
  return `농지법_위반_후보.${format}`;
}

/** blob을 파일로 내려받는다(브라우저 전용 — 서버 렌더에서는 아무 것도 하지 않는다) */
export function saveBlobAsFile(blob: Blob, fileName: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
