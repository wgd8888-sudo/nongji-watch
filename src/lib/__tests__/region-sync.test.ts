import { describe, expect, it } from "vitest";
import {
  decideRegion,
  earliestNextSync,
  type RegionSyncRecord,
} from "../store/region-sync";
import { MemoryRegionSyncStore } from "../store/region-sync-local";

/**
 * Firestore REST 는 문서 필드를 알파벳 순으로 돌려준다.
 * 필드 순서가 달라도 complete 기록이 확실히 저장되는지 확인하는 저장소.
 */
class ReorderingRegionSyncStore extends MemoryRegionSyncStore {
  async get(sigunguCd: string): Promise<RegionSyncRecord | null> {
    const record = await super.get(sigunguCd);
    if (!record) return null;
    return Object.fromEntries(Object.entries(record).reverse()) as unknown as RegionSyncRecord;
  }
}

const TTL = 24 * 60 * 60 * 1000;
const LOCK = 3 * 60 * 1000;

function record(overrides: Partial<RegionSyncRecord> = {}): RegionSyncRecord {
  return {
    sigunguCd: "43770",
    regionName: "음성군",
    status: "completed",
    startedAt: "2026-11-29T00:00:00.000Z",
    completedAt: "2026-11-29T00:03:00.000Z",
    lastSyncedAt: "2026-11-29T00:03:00.000Z",
    nextAllowedAt: "2026-11-30T00:03:00.000Z",
    candidateCount: 40,
    lastRunId: "run-1",
    lastError: null,
    updatedAt: "2026-11-29T00:03:00.000Z",
    ...overrides,
  };
}

describe("시군구 24시간 캐시 판단", () => {
  it("기록이 없으면 수집한다", () => {
    expect(decideRegion(null, new Date("2026-11-30T00:00:00Z"), TTL, LOCK).decision).toBe("acquired");
  });

  it("24시간 안에 수집 완료한 시군구는 건너뛴다", () => {
    const verdict = decideRegion(record(), new Date("2026-11-29T12:00:00Z"), TTL, LOCK);
    expect(verdict.decision).toBe("cached");
  });

  it("24시간이 지나면 다시 수집한다", () => {
    const verdict = decideRegion(record(), new Date("2026-11-30T00:03:01Z"), TTL, LOCK);
    expect(verdict.decision).toBe("acquired");
  });

  it("nextAllowedAt 이 없어도 lastSyncedAt 기준 24시간을 적용한다", () => {
    const verdict = decideRegion(
      record({ nextAllowedAt: null }),
      new Date("2026-11-29T23:00:00Z"),
      TTL,
      LOCK,
    );
    expect(verdict.decision).toBe("cached");
  });

  it("3분 이내 실행 중인 시군구는 동시 실행을 막는다", () => {
    const running = record({ status: "running", startedAt: "2026-11-30T00:00:00Z" });
    expect(decideRegion(running, new Date("2026-11-30T00:02:00Z"), TTL, LOCK).decision).toBe("running");
  });

  it("3분이 지난 running 은 멈춘 실행으로 보고 다시 수집한다", () => {
    const running = record({ status: "running", startedAt: "2026-11-30T00:00:00Z" });
    expect(decideRegion(running, new Date("2026-11-30T00:04:00Z"), TTL, LOCK).decision).toBe("acquired");
  });

  it("실패 직후에는 재시도 쿨다운을 둔다", () => {
    const failed = record({
      status: "failed",
      nextAllowedAt: "2026-11-30T00:10:00Z",
      lastError: "HTTP 429",
    });
    expect(decideRegion(failed, new Date("2026-11-30T00:05:00Z"), TTL, LOCK).decision).toBe("cooldown");
    expect(decideRegion(failed, new Date("2026-11-30T00:10:01Z"), TTL, LOCK).decision).toBe("acquired");
  });
});

describe("수집 소스 지문(sourceKey)", () => {
  it("소스가 같으면 캐시, 다르면 다시 수집한다", () => {
    // record() 는 2026-11-29 00:03 수집 · 11-30 00:03 까지 캐시 → 그 안의 시각으로 판단
    const now = new Date("2026-11-29T12:00:00Z");
    const completed = record({ sourceKey: "farmmap:v1" });
    expect(decideRegion(completed, now, TTL, LOCK, "farmmap:v1").decision).toBe("cached");
    const changed = decideRegion(completed, now, TTL, LOCK, "vworld:v1");
    expect(changed.decision).toBe("acquired");
    expect(changed.message).toContain("소스");
  });

  it("소스 지문을 넘기지 않으면 예전처럼 24시간 캐시만 본다", () => {
    const now = new Date("2026-11-29T12:00:00Z");
    expect(decideRegion(record({ sourceKey: "farmmap:v1" }), now, TTL, LOCK).decision).toBe("cached");
  });

  it("저장된 지문이 없던 문서는 소스가 정해지면 다시 수집한다", () => {
    const now = new Date("2026-11-29T12:00:00Z");
    expect(decideRegion(record(), now, TTL, LOCK, "farmmap:v1").decision).toBe("acquired");
  });

  it("complete 기록에 소스 지문이 저장된다", async () => {
    const store = new MemoryRegionSyncStore();
    const now = new Date("2026-11-30T00:00:00Z");
    await store.acquire({ sigunguCd: "43750", regionName: "진천군", runId: "run-1", now, sourceKey: "farmmap:v1" });
    const saved = await store.complete({
      sigunguCd: "43750",
      regionName: "진천군",
      runId: "run-1",
      now,
      candidateCount: 5,
      sourceKey: "farmmap:v1",
    });
    expect(saved.sourceKey).toBe("farmmap:v1");
    const reloaded = await store.get("43750");
    expect(reloaded?.sourceKey).toBe("farmmap:v1");
  });
});

describe("메모리 시군구 캐시 (24시간 캐시 · 동시 실행 락)", () => {
  it("첫 실행은 수집하고, 완료 후 24시간은 캐시로 건너뛴다", async () => {
    const store = new MemoryRegionSyncStore(TTL, LOCK);
    const now = new Date("2026-11-30T00:00:00Z");

    const first = await store.acquire({ sigunguCd: "43770", regionName: "음성군", runId: "run-1", now });
    expect(first.decision).toBe("acquired");

    await store.complete({
      sigunguCd: "43770",
      regionName: "음성군",
      runId: "run-1",
      now,
      candidateCount: 40,
      dongs: [{ code: "250", name: "음성읍" }],
      dongSource: "static",
    });

    const second = await store.acquire({
      sigunguCd: "43770",
      regionName: "음성군",
      runId: "run-2",
      now: new Date("2026-11-30T12:00:00Z"),
    });
    expect(second.decision).toBe("cached");
    expect(second.candidateCount).toBe(40);
    expect(second.nextAllowedAt).toBe("2026-12-01T00:00:00.000Z");
    // 저장된 법정동 목록은 다음 수집 때 재사용한다.
    expect(second.state?.dongs).toEqual([{ code: "250", name: "음성읍" }]);

    const third = await store.acquire({
      sigunguCd: "43770",
      regionName: "음성군",
      runId: "run-3",
      now: new Date("2026-12-01T00:00:01Z"),
    });
    expect(third.decision).toBe("acquired");
  });

  it("동시에 두 요청이 들어오면 하나만 락을 얻는다", async () => {
    const store = new MemoryRegionSyncStore(TTL, LOCK);
    const now = new Date("2026-11-30T00:00:00Z");
    const [a, b] = await Promise.all([
      store.acquire({ sigunguCd: "43750", regionName: "진천군", runId: "run-a", now }),
      store.acquire({ sigunguCd: "43750", regionName: "진천군", runId: "run-b", now }),
    ]);

    expect([a.decision, b.decision].sort()).toEqual(["acquired", "running"]);
  });

  it("수집 실패를 기록하면 쿨다운 동안 건너뛴다", async () => {
    const store = new MemoryRegionSyncStore(TTL, LOCK);
    const now = new Date("2026-11-30T00:00:00Z");
    await store.acquire({ sigunguCd: "43750", regionName: "진천군", runId: "run-1", now });
    await store.fail({ sigunguCd: "43750", regionName: "진천군", runId: "run-1", now, error: "HTTP 429" });

    const result = await store.acquire({
      sigunguCd: "43750",
      regionName: "진천군",
      runId: "run-2",
      now: new Date("2026-11-30T00:05:00Z"),
    });
    expect(result.decision).toBe("cooldown");
    const saved = await store.get("43750");
    expect(saved?.status).toBe("failed");
    expect(saved?.lastError).toBe("HTTP 429");
  });

  it("필드 순서가 달라도 수집 완료 기록을 반드시 남긴다 (Firestore 필드 정렬 대응)", async () => {
    const store = new ReorderingRegionSyncStore(TTL, LOCK);
    const now = new Date("2026-11-30T00:00:00Z");
    await store.acquire({ sigunguCd: "43770", regionName: "음성군", runId: "run-1", now });
    await store.complete({ sigunguCd: "43770", regionName: "음성군", runId: "run-1", now, candidateCount: 42 });

    const saved = await store.get("43770");
    expect(saved?.status).toBe("completed");
    expect(saved?.candidateCount).toBe(42);
    expect(saved?.lastSyncedAt).toBe(now.toISOString());

    const next = await store.acquire({
      sigunguCd: "43770",
      regionName: "음성군",
      runId: "run-2",
      now: new Date("2026-11-30T01:00:00Z"),
    });
    expect(next.decision).toBe("cached");
  });

  it("다른 실행이 소유한 기록은 덮어쓰지 않는다", async () => {
    const store = new MemoryRegionSyncStore(TTL, LOCK);
    const now = new Date("2026-11-30T00:00:00Z");
    await store.acquire({ sigunguCd: "43770", regionName: "음성군", runId: "run-1", now });
    // 소유자가 아닌 실행의 완료 기록은 반영되지 않는다.
    await store.complete({ sigunguCd: "43770", regionName: "음성군", runId: "run-other", now, candidateCount: 9 });
    const saved = await store.get("43770");
    expect(saved?.status).toBe("running");
    expect(saved?.candidateCount).toBe(0);
  });

  it("가장 이른 다음 갱신 시각을 고른다", () => {
    const at = earliestNextSync([
      { sigunguCd: "1", regionName: "A", lastSyncedAt: null, nextAllowedAt: "2026-12-01T05:00:00Z", candidateCount: 0, reason: "cached", message: "" },
      { sigunguCd: "2", regionName: "B", lastSyncedAt: null, nextAllowedAt: "2026-12-01T02:00:00Z", candidateCount: 0, reason: "cached", message: "" },
    ]);
    expect(at).toBe("2026-12-01T02:00:00.000Z");
    expect(earliestNextSync([])).toBeNull();
  });
});
