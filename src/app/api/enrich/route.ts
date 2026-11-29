import { NextResponse } from "next/server";
import { enrichFarmlands, needsFarmland, type EnrichOptions } from "@/lib/enrich";
import { createStore } from "@/lib/store";
import { getParcelSourceInfo } from "@/lib/config/env";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Vercel Hobby 최대 함수 실행 시간(60초). enrichFarmlands 는 내부 시간 예산으로 먼저 끝난다. */
export const maxDuration = 60;

/**
 * POST /api/enrich — 인접 농지(팜맵·연속지적도) 보강을 이어서 실행한다.
 * 한 번에 60초 안에서 처리하고, 남은 후보는 "수집 대기(pending)"로 남겨 다시 호출하면 이어서 채운다.
 * body(선택): { regionCodes?: string[], limit?: number, radiusM?: number, budgetMs?: number }
 */
export async function POST(request: Request) {
  let body: EnrichOptions = {};
  try {
    body = (await request.json()) as EnrichOptions;
  } catch {
    body = {};
  }
  try {
    const url = new URL(request.url);
    const region = url.searchParams.get("regionCodes") ?? url.searchParams.get("region");
    if (region) body.regionCodes = region.split(",").map((code) => code.trim()).filter(Boolean);
    const radius = url.searchParams.get("radiusM");
    if (radius) body.radiusM = Number(radius);
    const budget = url.searchParams.get("budgetMs");
    if (budget) body.budgetMs = Number(budget);

    const result = await enrichFarmlands(body);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "인접 농지 보강 실패" },
      { status: 500 },
    );
  }
}

/** GET /api/enrich — 외부 API 호출 없이 남은(수집 대기) 후보 수만 알려준다. */
export async function GET() {
  const source = getParcelSourceInfo();
  try {
    const candidates = await createStore().list();
    const pending = candidates.filter((candidate) => needsFarmland(candidate, source.kind));
    return NextResponse.json(
      {
        ok: true,
        source: source.kind,
        sourceName: source.name,
        total: candidates.length,
        pending: pending.length,
        ready: candidates.filter((candidate) => candidate.landStatus === "verified").length,
        pendingByRegion: pending.reduce<Record<string, number>>((acc, candidate) => {
          acc[candidate.sigunguName] = (acc[candidate.sigunguName] ?? 0) + 1;
          return acc;
        }, {}),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "저장소 조회 실패" },
      { status: 500 },
    );
  }
}
