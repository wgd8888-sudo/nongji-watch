import { NextResponse } from "next/server";
import { runPipeline } from "@/lib/pipeline/runner";
import { createStore } from "@/lib/store";
import { getDataMode, getLandStatus, getParcelSourceInfo } from "@/lib/config/env";
import {
  earliestNextSync,
  regionSyncLockMs,
  regionSyncTtlHours,
  regionSyncTtlMs,
  toRegionSyncView,
} from "@/lib/store/region-sync";
import { createRegionSync } from "@/lib/store";
import type { PipelineOptions, RegionSyncView } from "@/lib/types";
import { needsFarmland } from "@/lib/enrich";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** Vercel Hobby 플랜의 최대 함수 실행 시간(60초). 파이프라인은 내부 시간 예산으로 이보다 먼저 끝난다. */
export const maxDuration = 60;

/**
 * POST /api/pipeline (= /api/pipeline/run, /api/run)
 * 요청 본문의 목업 옵션(forceMock/allowMock)은 무시한다 — 운영은 항상 실데이터만 쓴다.
 */
export async function POST(request: Request) {
  let body: Partial<PipelineOptions> = {};
  try {
    body = (await request.json()) as Partial<PipelineOptions>;
  } catch {
    body = {};
  }
  const { allowMock: _allowMock, ...safeBody } = body as Partial<PipelineOptions> & {
    allowMock?: boolean;
  };
  // 예전 UI가 보내던 forceMock 도 무시한다 (운영은 항상 실데이터만 사용).
  delete (safeBody as Record<string, unknown>).forceMock;
  void _allowMock;

  // 외부 스케줄러는 { regions: ["43770"] } 형태로도 보낸다.
  const aliasRegions = (body as { regions?: unknown }).regions;
  if (!safeBody.regionCodes && Array.isArray(aliasRegions)) {
    safeBody.regionCodes = aliasRegions.map((code) => String(code).trim()).filter(Boolean);
  }
  delete (safeBody as Record<string, unknown>).regions;

  try {
    // 가벼운 실행(지역·기간 지정)은 쿼리스트링으로도 받는다.
    const url = new URL(request.url);
    const queryRegion = url.searchParams.get("regionCodes") ?? url.searchParams.get("region");
    if (queryRegion) {
      safeBody.regionCodes = queryRegion.split(",").map((code) => code.trim()).filter(Boolean);
    }
    const months = url.searchParams.get("months");
    if (months) safeBody.months = Number(months);
    const baseDate = url.searchParams.get("baseDate");
    if (baseDate) safeBody.baseDate = baseDate;

    const summary = await runPipeline(safeBody);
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

/**
 * GET /api/pipeline — 시군구 캐시 상태 조회 (외부 API 호출 없음).
 * 어느 시군구가 언제 수집됐고 언제 다시 수집할 수 있는지 보여준다.
 */
export async function GET() {
  const sync = createRegionSync();
  const ttlMs = sync.ttlMs ?? regionSyncTtlMs();
  const lockMs = sync.lockMs ?? regionSyncLockMs();
  let regions: RegionSyncView[] = [];
  let storeCount = 0;
  let pendingFarmland = 0;
  let error: string | null = null;

  try {
    const records = await sync.list();
    regions = records.map((record) =>
      toRegionSyncView({
        sigunguCd: record.sigunguCd,
        regionName: record.regionName,
        decision:
          record.status === "completed" ? "cached" : record.status === "running" ? "running" : "cooldown",
        lastSyncedAt: record.lastSyncedAt,
        nextAllowedAt: record.nextAllowedAt,
        candidateCount: record.candidateCount,
        message:
          record.status === "completed"
            ? "최근 24시간 내 수집 완료"
            : record.status === "running"
              ? "수집 진행 중"
              : `수집 실패 — ${record.lastError ?? "원인 미상"}`,
        lastError: record.lastError,
        startedAt: record.startedAt,
      }),
    );
  } catch (caught) {
    error = caught instanceof Error ? caught.message : "캐시 상태 조회 실패";
  }

  const parcelSource = getParcelSourceInfo();
  try {
    const candidates = await createStore().list();
    storeCount = candidates.length;
    // 인접 농지를 아직 실데이터로 채우지 못한 후보(수집 대기·미조회·옛 문서) 수
    pendingFarmland = candidates.filter((candidate) => needsFarmland(candidate, parcelSource.kind)).length;
  } catch {
    storeCount = 0;
  }

  return NextResponse.json(
    {
      ok: error === null,
      now: new Date().toISOString(),
      dataMode: getDataMode(),
      landStatus: getLandStatus(),
      parcelSource,
      candidateCount: storeCount,
      pendingFarmland,
      ttlHours: regionSyncTtlHours(ttlMs),
      lockMinutes: Math.round(lockMs / 60000),
      store: sync.kind,
      nextSyncAt: earliestNextSync(regions),
      regions,
      ...(error ? { error } : {}),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
