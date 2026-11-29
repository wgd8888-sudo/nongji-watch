import { NextResponse } from "next/server";
import { createStore } from "@/lib/store";
import { filterCandidates, parseFilter } from "@/lib/server/query";
import { getDataMode, getLandStatus, getParcelSourceInfo } from "@/lib/config/env";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 후보 목록. 전국 불특정 다수가 조회하므로 CDN 캐시(60초 + 5분 stale)를 붙여
 * Firestore 읽기 한도(일 50k)를 아낀다. 저장이 바뀌면 최대 1분 안에 반영된다.
 */
const CANDIDATES_CACHE_CONTROL = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const filter = parseFilter(url.searchParams);

  try {
    const store = createStore();
    const all = await store.list();
    const candidates = filterCandidates(all, filter);
    return NextResponse.json(
      {
        candidates,
        total: all.length,
        filtered: candidates.length,
        dataMode: getDataMode(),
        landStatus: getLandStatus(),
        parcelSource: getParcelSourceInfo(),
        fetchedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": CANDIDATES_CACHE_CONTROL } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        candidates: [],
        total: 0,
        filtered: 0,
        error: error instanceof Error ? error.message : "후보 조회 실패",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function DELETE() {
  try {
    const removed = await createStore().clear();
    return NextResponse.json({ ok: true, removed }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "초기화 실패" },
      { status: 500 },
    );
  }
}
