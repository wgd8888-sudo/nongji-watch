import { NextResponse } from "next/server";
import { runPipeline } from "@/lib/pipeline/runner";
import type { PipelineOptions } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Vercel Hobby 플랜의 최대 함수 실행 시간(60초). 파이프라인은 내부 시간 예산으로 이보다 먼저 끝난다. */
export const maxDuration = 60;

export async function POST(request: Request) {
  let body: Partial<PipelineOptions> = {};
  try {
    body = (await request.json()) as Partial<PipelineOptions>;
  } catch {
    body = {};
  }

  try {
    // 가벼운 실행(지역·기간 지정)은 쿼리스트링으로도 받는다.
    const url = new URL(request.url);
    const queryRegion = url.searchParams.get("regionCodes") ?? url.searchParams.get("region");
    if (queryRegion) {
      body.regionCodes = queryRegion.split(",").map((code) => code.trim()).filter(Boolean);
    }
    const months = url.searchParams.get("months");
    if (months) body.months = Number(months);
    const baseDate = url.searchParams.get("baseDate");
    if (baseDate) body.baseDate = baseDate;

    const summary = await runPipeline(body);
    return NextResponse.json({ ok: true, summary });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "파이프라인 실행 실패",
      },
      { status: 500 },
    );
  }
}
