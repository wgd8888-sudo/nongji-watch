import { NextResponse } from "next/server";
import { createStore, getStoreInfo } from "@/lib/store";
import { filterCandidates, parseFilter } from "@/lib/server/query";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const filter = parseFilter(url.searchParams);

  try {
    const store = createStore();
    const all = await store.list();
    const candidates = filterCandidates(all, filter);
    return NextResponse.json({
      candidates,
      total: all.length,
      filtered: candidates.length,
      store: getStoreInfo(),
      fetchedAt: new Date().toISOString(),
    });
  } catch (error) {
    return NextResponse.json(
      {
        candidates: [],
        total: 0,
        filtered: 0,
        error: error instanceof Error ? error.message : "후보 조회 실패",
        store: getStoreInfo(),
      },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  try {
    const removed = await createStore().clear();
    return NextResponse.json({ ok: true, removed });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "초기화 실패" },
      { status: 500 },
    );
  }
}
