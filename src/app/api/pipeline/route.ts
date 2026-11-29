import { NextResponse } from "next/server";
import { runPipeline } from "@/lib/pipeline/runner";
import type { PipelineOptions } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  let body: Partial<PipelineOptions> = {};
  try {
    body = (await request.json()) as Partial<PipelineOptions>;
  } catch {
    body = {};
  }

  try {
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
