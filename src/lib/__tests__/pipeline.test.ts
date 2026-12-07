import { afterEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import { randomUUID } from "node:crypto";
import { runPipeline } from "../pipeline/runner";
import { createAdapters } from "../adapters";
import type { AdapterBundle } from "../adapters";
import { LocalJsonStore } from "../store/local";
import { MemoryRegionSyncStore } from "../store/region-sync-local";
import { M2_PER_PYEONG } from "../constants";
import type { PipelineOptions } from "../types";

const tmpFiles: string[] = [];

function tempPath(): string {
  const file = path.join(os.tmpdir(), `nongji-pipeline-${randomUUID()}.json`);
  tmpFiles.push(file);
  return file;
}

afterEach(async () => {
  for (const file of tmpFiles.splice(0)) {
    await fs.rm(file, { force: true });
  }
});

/**
 * 목업 어댑터는 단위 테스트에서만 쓴다.
 * 시군구 캐시는 TTL 0(항상 만료)인 메모리 저장소로 두어 매 실행이 실제로 돌게 한다.
 */
function runMock(overrides: Partial<PipelineOptions> = {}, store = new LocalJsonStore(tempPath())) {
  return runPipeline(
    { baseDate: "2026-11-29", months: 18, ...overrides },
    {
      adapters: createAdapters({ allowMock: true }),
      store,
      regionSync: new MemoryRegionSyncStore(0, 0),
      allowMock: true,
    },
  );
}

describe("파이프라인 (목업 모드 · 테스트 전용)", () => {
  it("캐시 확인→수집→필터→공간→POI→스코어→저장 단계를 모두 기록한다", async () => {
    const summary = await runMock();

    expect(summary.stages.map((s) => s.stage)).toEqual([
      "cache",
      "collect",
      "filter",
      "spatial",
      "poi",
      "score",
      "store",
    ]);
    expect(summary.stages.every((s) => s.status !== "error")).toBe(true);
    expect(summary.candidates).toHaveLength(11);
    expect(summary.dataMode).toBe("mock");
    expect(summary.counts.collected).toBe(14); // 18개월 밖 2건 제외
    expect(summary.counts.filtered).toBe(11);
    expect(summary.executedRegions.map((r) => r.sigunguCd).sort()).toEqual(["43750", "43770"]);
  });

  it("대지면적 범위를 벗어난 건과 근생이 아닌 건을 제외한다", async () => {
    const summary = await runMock({ minPlatAreaM2: 99, maxPlatAreaM2: 661 });

    for (const candidate of summary.candidates) {
      expect(candidate.platAreaM2).toBeGreaterThanOrEqual(99);
      expect(candidate.platAreaM2).toBeLessThanOrEqual(661);
      expect(candidate.mainUseName).toContain("근린생활시설");
      expect(candidate.permitDate >= "2025-05-29").toBe(true);
      expect(candidate.permitDate <= "2026-11-29").toBe(true);
    }
  });

  it("인접 농지에서 자기 필지(PNU)를 제외하고 반경을 지킨다", async () => {
    const summary = await runMock({ radiusM: 25 });

    const withFarmland = summary.candidates.filter((c) => c.farmlands.length > 0);
    expect(withFarmland.length).toBeGreaterThan(0);

    for (const candidate of summary.candidates) {
      for (const parcel of candidate.farmlands) {
        expect(parcel.pnu).not.toBe(candidate.pnu);
        expect(parcel.distanceM).toBeLessThanOrEqual(25);
        expect(["전", "답", "과"]).toContain(parcel.jimok);
        // 목업 필지는 테스트 어댑터에서만 나온다 (운영 경로에서는 생성되지 않음)
        expect(parcel.sourceStatus).toBe("mock");
      }
      const counts = candidate.farmlandStats;
      expect(counts.total).toBe(candidate.farmlands.length);
      expect(counts.jeon + counts.dap + counts.gwa).toBe(counts.total);
    }
  });

  it("두 번 실행해도 후보가 중복 저장되지 않는다 (UPSERT)", async () => {
    const file = tempPath();
    const store = new LocalJsonStore(file);

    const first = await runMock({}, store);
    const second = await runMock({}, store);

    expect(second.counts.inserted).toBe(0);
    expect(second.counts.updated).toBe(first.candidates.length);

    const saved = await store.list();
    expect(saved).toHaveLength(first.candidates.length);
    expect(saved.every((c) => c.seenCount === 2)).toBe(true);
  });

  it("후보는 점수 내림차순으로 정렬된다", async () => {
    const summary = await runMock();
    const scores = summary.candidates.map((c) => c.score.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it("평수 파라미터를 조정하면 대상이 바뀐다", async () => {
    const summary = await runMock({ minPlatAreaM2: 99, maxPlatAreaM2: Math.round(50 * M2_PER_PYEONG) });
    expect(summary.candidates.length).toBeLessThan(11);
    expect(summary.candidates.every((c) => c.platAreaM2 <= 166)).toBe(true);
    expect(summary.candidates.some((c) => c.platAreaM2 > 166)).toBe(false);
  });

  it("지도 POI 매칭 장소 좌표를 후보 자체 좌표로 저장한다", async () => {
    const base = createAdapters({ allowMock: true });
    const bundle: AdapterBundle = {
      ...base,
      poi: {
        name: "테스트 지도",
        live: true,
        verify: async () => ({
          status: "verified",
          matchedCount: 1,
          respondedCount: 1,
          primaryName: "테스트 카페",
          primaryCategory: "카페",
          providers: [
            {
              provider: "kakao",
              status: "verified",
              matchedName: "테스트 카페",
              category: "카페",
              address: "충북 진천군 덕산읍 용몽리 379",
              distanceM: 2.1,
              nameSimilarity: 1,
              message: null,
              lat: 36.910435,
              lng: 127.516799,
              checkedAt: "2026-12-07T00:00:00.000Z",
            },
          ],
          checkedAt: "2026-12-07T00:00:00.000Z",
        }),
      },
    };
    const store = new LocalJsonStore(tempPath());
    const summary = await runPipeline(
      { baseDate: "2026-11-29", months: 18 },
      { adapters: bundle, store, regionSync: new MemoryRegionSyncStore(0, 0), allowMock: true },
    );

    expect(summary.candidates.length).toBeGreaterThan(0);
    for (const candidate of summary.candidates) {
      expect(candidate.lat).toBe(36.910435);
      expect(candidate.lng).toBe(127.516799);
      expect(candidate.coordSource).toBe("kakao");
      expect(candidate.coordPrecision).toBe("place");
    }
    const saved = await store.get(summary.candidates[0].id);
    expect(saved?.lat).toBe(36.910435);
    expect(saved?.coordPrecision).toBe("place");
  });
});
