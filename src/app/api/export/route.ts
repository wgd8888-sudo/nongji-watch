import { createStore } from "@/lib/store";
import { describeCandidateFilter, fileNameTagOf, filterCandidates, parseFilter } from "@/lib/server/query";
import { buildCsv, csvFileName, csvIncludesFieldRecords } from "@/lib/report/csv";
import { buildMarkdownReport, markdownFileName } from "@/lib/report/markdown";
import { todayISO } from "@/lib/config/options";
import { parseFieldRecords, type FieldRecordMap } from "@/lib/field-export";
import { sortCandidatesForExport } from "@/lib/field-plan";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function contentDisposition(fileName: string): string {
  return `attachment; filename="nongji_candidates.txt"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/**
 * CSV·Markdown 내려받기.
 * - `GET`: 지금까지의 형식 그대로(현장 기록 없음 — 기존 링크·북마크 호환).
 * - `POST`: 화면이 브라우저 현장 기록 요약을 본문(`{ notes: {후보ID: {...}} }`)으로 보내면
 *   같은 필터 결과에 그 기록(방문일·동시 주차·체크 수·사진 장수·메모)을 함께 담아 준다.
 *   사진 본문(data URL)은 받지 않고, 받은 요약은 어디에도 저장하지 않는다(응답에만 사용).
 */
async function buildExport(request: Request, fieldRecords: FieldRecordMap): Promise<Response> {
  const url = new URL(request.url);
  const format = (url.searchParams.get("format") ?? "csv").toLowerCase();
  const filter = parseFilter(url.searchParams);
  const baseDate = url.searchParams.get("baseDate") ?? todayISO();

  const store = createStore();
  const all = await store.list();
  // 화면에서 고른 정렬(미확인·고득점 / 점수 높은 순)을 파일에도 그대로 적용한다.
  const filtered = filterCandidates(all, filter);
  const candidates = sortCandidatesForExport(filtered, filter.sort ?? "priority", fieldRecords);
  const filters = describeCandidateFilter(filter);

  // 현장 기록이 실제로 이 목록에 걸릴 때만 형식(열·머리말·파일명)을 바꾼다.
  const withFieldRecords = csvIncludesFieldRecords(candidates, fieldRecords);
  const baseTag = fileNameTagOf(filter);
  const fileNameTag = [baseTag, withFieldRecords ? "현장기록" : null].filter(Boolean).join("_") || null;

  if (format === "md" || format === "markdown") {
    const modeParam = url.searchParams.get("dataMode");
    const dataMode =
      modeParam === "live" || modeParam === "mock" || modeParam === "mixed" || modeParam === "unconfigured"
        ? modeParam
        : undefined;
    const markdown = buildMarkdownReport(candidates, {
      generatedAt: new Date().toISOString(),
      dataMode,
      filters,
      fieldRecords: withFieldRecords ? fieldRecords : undefined,
    });
    return new Response(markdown, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": contentDisposition(markdownFileName(baseDate, fileNameTag)),
        "Cache-Control": "no-store",
      },
    });
  }

  const csv = buildCsv(candidates, { records: withFieldRecords ? fieldRecords : undefined });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": contentDisposition(csvFileName(baseDate, fileNameTag)),
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: Request) {
  return buildExport(request, {});
}

export async function POST(request: Request) {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const container = body && typeof body === "object" && !Array.isArray(body) ? (body as { notes?: unknown }) : {};
  // 형식이 맞지 않는 값은 버리고, 나머지 기록만으로 내보낸다(내보내기 자체를 막지 않는다).
  return buildExport(request, parseFieldRecords(container.notes));
}
