import { afterEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import { randomUUID } from "node:crypto";
import { runPipeline } from "../pipeline/runner";
import { createAdapters, type AdapterBundle } from "../adapters";
import { UnconfiguredParcelSource } from "../adapters/unconfigured";
import { LocalJsonStore } from "../store/local";
import { MemoryRegionSyncStore } from "../store/region-sync-local";

const tmpFiles: string[] = [];

function tempPath(): string {
  const file = path.join(os.tmpdir(), `nongji-cache-${randomUUID()}.json`);
  tmpFiles.push(file);
  return file;
}

afterEach(async () => {
  for (const file of tmpFiles.splice(0)) {
    await fs.rm(file, { force: true });
  }
});

/** 외부 호출 횟수를 세는 래퍼 — 캐시된 실행에서 호출이 0회인지 확인한다. */
function counting(inner: AdapterBundle) {
  const calls = { permits: 0, parcels: 0, poi: 0, register: 0 };
  const bundle: AdapterBundle = {
    buildings: {
      name: inner.buildings.name,
      live: inner.buildings.live,
      fetchPermits: async (context) => {
        calls.permits += 1;
        return inner.buildings.fetchPermits(context);
      },
      fetchRegisterDetail: async (record, context) => {
        calls.register += 1;
        return inner.buildings.fetchRegisterDetail(record, context);
      },
    },
    parcels: {
      name: inner.parcels.name,
      live: inner.parcels.live,
      geocode: (address) => inner.parcels.geocode(address),
      findNearby: async (query) => {
        calls.parcels += 1;
        return inner.parcels.findNearby(query);
      },
    },
    poi: {
      name: inner.poi.name,
      live: inner.poi.live,
      verify: async (query) => {
        calls.poi += 1;
        return inner.poi.verify(query);
      },
    },
    usingMock: inner.usingMock,
    status: inner.status,
  };
  return { calls, bundle };
}

describe("시군구 24시간 캐시 (파이프라인)", () => {
  it("두 번째 실행은 외부 API를 한 번도 호출하지 않고 캐시로 건너뛴다", async () => {
    const store = new LocalJsonStore(tempPath());
    const regionSync = new MemoryRegionSyncStore();
    const { calls, bundle } = counting(createAdapters({ allowMock: true }));
    const options = { baseDate: "2026-11-29", months: 18, regionCodes: ["43750", "43770"] };

    const first = await runPipeline(options, { adapters: bundle, store, regionSync, allowMock: true });
    expect(first.executedRegions.map((r) => r.sigunguCd).sort()).toEqual(["43750", "43770"]);
    expect(first.cachedRegions).toHaveLength(0);
    expect(first.candidates.length).toBeGreaterThan(0);
    expect(first.nextSyncAt).not.toBeNull();
    const callsAfterFirst = { ...calls };
    expect(callsAfterFirst.permits).toBe(1);

    const second = await runPipeline(options, { adapters: bundle, store, regionSync, allowMock: true });
    expect(second.cachedRegions.map((r) => r.sigunguCd).sort()).toEqual(["43750", "43770"]);
    expect(second.executedRegions).toHaveLength(0);
    expect(second.candidates).toHaveLength(0);
    expect(calls).toEqual(callsAfterFirst); // 외부 API 0회 추가 호출
    expect(second.stages.find((s) => s.stage === "cache")?.status).toBe("skipped");
    expect(second.stages.filter((s) => s.stage !== "cache").every((s) => s.status === "skipped")).toBe(true);
    expect(second.counts.collected).toBe(0);
  });

  it("한 시군구만 캐시에 걸리면 나머지만 수집한다", async () => {
    const regionSync = new MemoryRegionSyncStore();
    const { calls, bundle } = counting(createAdapters({ allowMock: true }));
    const now = new Date("2026-11-30T00:00:00Z");

    await regionSync.acquire({ sigunguCd: "43750", regionName: "진천군", runId: "seed", now });
    await regionSync.complete({
      sigunguCd: "43750",
      regionName: "진천군",
      runId: "seed",
      now,
      candidateCount: 3,
      // 목업 어댑터 실행의 소스 지문 (실제 소스와 같아야 캐시로 건너뛴다)
      sourceKey: "none:v1",
    });

    const summary = await runPipeline(
      { baseDate: "2026-11-29", regionCodes: ["43750", "43770"] },
      { adapters: bundle, store: new LocalJsonStore(tempPath()), regionSync, allowMock: true, now: () => now },
    );

    expect(summary.cachedRegions.map((r) => r.sigunguCd)).toEqual(["43750"]);
    expect(summary.executedRegions.map((r) => r.sigunguCd)).toEqual(["43770"]);
    expect(calls.permits).toBe(1);
    expect(summary.candidates.every((c) => c.sigunguCode === "43770")).toBe(true);
    expect(summary.stages.find((s) => s.stage === "cache")?.status).toBe("partial");
    expect(summary.nextSyncAt).not.toBeNull();
  });

  it("인접 농지 소스가 바뀌면 24시간 캐시가 남아 있어도 다시 수집한다", async () => {
    const regionSync = new MemoryRegionSyncStore();
    const { calls, bundle } = counting(createAdapters({ allowMock: true }));
    const now = new Date("2026-11-30T00:00:00Z");

    await regionSync.acquire({ sigunguCd: "43770", regionName: "음성군", runId: "seed", now });
    await regionSync.complete({
      sigunguCd: "43770",
      regionName: "음성군",
      runId: "seed",
      now,
      candidateCount: 3,
      sourceKey: "none:v1",
    });

    // farmmap 소스로 간주되는 어댑터 번들
    const bundleWithSource: AdapterBundle = {
      ...bundle,
      parcels: { ...bundle.parcels, kind: "farmmap" },
      status: { ...bundle.status, parcels: { ...bundle.status.parcels, kind: "farmmap" } },
    };

    const summary = await runPipeline(
      { baseDate: "2026-11-29", regionCodes: ["43770"] },
      { adapters: bundleWithSource, store: new LocalJsonStore(tempPath()), regionSync, allowMock: true, now: () => now },
    );

    expect(summary.executedRegions.map((r) => r.sigunguCd)).toEqual(["43770"]);
    expect(summary.cachedRegions).toHaveLength(0);
    expect(summary.executedRegions[0].message).toContain("이번 실행에서 수집 완료");
    expect(calls.permits).toBe(1);
  });

  it("다른 실행이 3분 락을 잡은 시군구는 수집하지 않는다", async () => {
    const regionSync = new MemoryRegionSyncStore();
    const { calls, bundle } = counting(createAdapters({ allowMock: true }));
    const now = new Date("2026-11-30T00:00:00Z");

    await regionSync.acquire({ sigunguCd: "43770", regionName: "음성군", runId: "other", now });

    const summary = await runPipeline(
      { baseDate: "2026-11-29", regionCodes: ["43770"] },
      { adapters: bundle, store: new LocalJsonStore(tempPath()), regionSync, allowMock: true, now: () => now },
    );

    expect(summary.executedRegions).toHaveLength(0);
    expect(summary.skippedRegions[0]?.reason).toBe("running");
    expect(calls.permits).toBe(0);
  });

  it("VWORLD 키가 없으면 가짜 필지를 만들지 않고 미연동으로 저장한다", async () => {
    const base = createAdapters({ allowMock: true });
    const bundle: AdapterBundle = { ...base, parcels: new UnconfiguredParcelSource() };
    const store = new LocalJsonStore(tempPath());

    const summary = await runPipeline(
      { baseDate: "2026-11-29" },
      { adapters: bundle, store, regionSync: new MemoryRegionSyncStore(), allowMock: true },
    );

    expect(summary.candidates.length).toBeGreaterThan(0);
    expect(summary.landStatus).toBe("unconfigured");
    for (const candidate of summary.candidates) {
      expect(candidate.farmlands).toEqual([]);
      expect(candidate.farmlandStats.total).toBe(0);
      expect(candidate.landStatus).toBe("unconfigured");
      expect(candidate.score.factors.find((f) => f.key === "farmlandCount")?.points).toBe(0);
    }
    expect(summary.warnings.some((warning) => warning.includes("가짜 필지"))).toBe(true);

    // 저장된 문서도 목업 필지 없이 남는다.
    const saved = await store.list();
    expect(saved.every((candidate) => candidate.farmlands.length === 0)).toBe(true);
  });

  it("외부 키가 하나도 없으면 수집하지 않고 미연동으로 보고한다", async () => {
    const summary = await runPipeline(
      { baseDate: "2026-11-29", regionCodes: ["43770"] },
      {
        adapters: createAdapters({}),
        store: new LocalJsonStore(tempPath()),
        regionSync: new MemoryRegionSyncStore(),
      },
    );

    expect(summary.candidates).toHaveLength(0);
    expect(summary.dataMode).toBe("unconfigured");
    expect(summary.landStatus).toBe("unconfigured");
    expect(summary.stages.find((s) => s.stage === "collect")?.status).toBe("error");
    expect(summary.stages.find((s) => s.stage === "collect")?.message).toContain("미연동");
    expect(summary.warnings.some((warning) => warning.includes("수집 실패"))).toBe(true);
    // 실패는 캐시 완료로 기록하지 않는다 (키를 넣으면 바로 다시 시도 가능).
    const records = await Promise.resolve(summary.skippedRegions);
    expect(records.length).toBeGreaterThan(0);
  });
});
