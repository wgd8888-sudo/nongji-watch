import { createStore } from "@/lib/store";
import { describeCandidateFilter, fileNameTagOf, filterCandidates, parseFilter } from "@/lib/server/query";
import { buildCsv, csvFileName } from "@/lib/report/csv";
import { buildMarkdownReport, markdownFileName } from "@/lib/report/markdown";
import { todayISO } from "@/lib/config/options";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function contentDisposition(fileName: string): string {
  return `attachment; filename="nongji_candidates.txt"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const format = (url.searchParams.get("format") ?? "csv").toLowerCase();
  const filter = parseFilter(url.searchParams);
  const baseDate = url.searchParams.get("baseDate") ?? todayISO();

  const store = createStore();
  const all = await store.list();
  const candidates = filterCandidates(all, filter);
  const filters = describeCandidateFilter(filter);
  const fileNameTag = fileNameTagOf(filter);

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
    });
    return new Response(markdown, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": contentDisposition(markdownFileName(baseDate, fileNameTag)),
        "Cache-Control": "no-store",
      },
    });
  }

  const csv = buildCsv(candidates);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": contentDisposition(csvFileName(baseDate, fileNameTag)),
      "Cache-Control": "no-store",
    },
  });
}
