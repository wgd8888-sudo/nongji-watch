import { afterEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import { randomUUID } from "node:crypto";
import { runPipeline } from "../pipeline/runner";
import { createAdapters } from "../adapters";
import { LocalJsonStore } from "../store/local";
import { M2_PER_PYEONG } from "../constants";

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

describe("파이프라인 (목업 모드)", () => {
  it("수집→필터→공간→POI→스코어→저장 6단계를 모두 기록한다", async () => {
    const store = new LocalJsonStore(tempPath());
    const summary = await runPipeline(
      { baseDate: "2026-11-29", months: 18, forceMock: true },
      { adapters: createAdapters({ forceMock: true }), store },
    );

    expect(summary.stages.map((s) => s.stage)).toEqual([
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
  });

  it("대지면적 범위를 벗어난 건과 근생이 아닌 건을 제외한다", async () => {
    const store = new LocalJsonStore(tempPath());
    const summary = await runPipeline(
      { baseDate: "2026-11-29", forceMock: true, minPlatAreaM2: 99, maxPlatAreaM2: 661 },
      { adapters: createAdapters({ forceMock: true }), store },
    );

    for (const candidate of summary.candidates) {
      expect(candidate.platAreaM2).toBeGreaterThanOrEqual(99);
      expect(candidate.platAreaM2).toBeLessThanOrEqual(661);
      expect(candidate.mainUseName).toContain("근린생활시설");
      expect(candidate.permitDate >= "2025-05-29").toBe(true);
      expect(candidate.permitDate <= "2026-11-29").toBe(true);
    }
  });

  it("인접 농지에서 자기 필지(PNU)를 제외하고 반경을 지킨다", async () => {
    const store = new LocalJsonStore(tempPath());
    const summary = await runPipeline(
      { baseDate: "2026-11-29", forceMock: true, radiusM: 25 },
      { adapters: createAdapters({ forceMock: true }), store },
    );

    const withFarmland = summary.candidates.filter((c) => c.farmlands.length > 0);
    expect(withFarmland.length).toBeGreaterThan(0);

    for (const candidate of summary.candidates) {
      for (const parcel of candidate.farmlands) {
        expect(parcel.pnu).not.toBe(candidate.pnu);
        expect(parcel.distanceM).toBeLessThanOrEqual(25);
        expect(["전", "답", "과"]).toContain(parcel.jimok);
      }
      const counts = candidate.farmlandStats;
      expect(counts.total).toBe(candidate.farmlands.length);
      expect(counts.jeon + counts.dap + counts.gwa).toBe(counts.total);
    }
  });

  it("두 번 실행해도 후보가 중복 저장되지 않는다 (UPSERT)", async () => {
    const file = tempPath();
    const store = new LocalJsonStore(file);
    const adapters = createAdapters({ forceMock: true });
    const options = { baseDate: "2026-11-29", forceMock: true };

    const first = await runPipeline(options, { adapters, store });
    const second = await runPipeline(options, { adapters, store });

    expect(second.counts.inserted).toBe(0);
    expect(second.counts.updated).toBe(first.candidates.length);

    const saved = await store.list();
    expect(saved).toHaveLength(first.candidates.length);
    expect(saved.every((c) => c.seenCount === 2)).toBe(true);
  });

  it("후보는 점수 내림차순으로 정렬된다", async () => {
    const store = new LocalJsonStore(tempPath());
    const summary = await runPipeline(
      { baseDate: "2026-11-29", forceMock: true },
      { adapters: createAdapters({ forceMock: true }), store },
    );
    const scores = summary.candidates.map((c) => c.score.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it("평수 파라미터를 조정하면 대상이 바뀐다", async () => {
    const store = new LocalJsonStore(tempPath());
    const summary = await runPipeline(
      { baseDate: "2026-11-29", forceMock: true, minPlatAreaM2: 99, maxPlatAreaM2: Math.round(50 * M2_PER_PYEONG) },
      { adapters: createAdapters({ forceMock: true }), store },
    );
    expect(summary.candidates.length).toBeLessThan(11);
    expect(summary.candidates.every((c) => c.platAreaM2 <= 166)).toBe(true);
    expect(summary.candidates.some((c) => c.platAreaM2 > 166)).toBe(false);
  });
});
