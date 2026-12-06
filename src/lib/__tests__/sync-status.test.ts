import { describe, expect, it } from "vitest";
import type { RegionSyncView } from "../types";
import {
  CACHE_STATE_LABEL,
  cacheWindowOf,
  collectionOverview,
  expiringThresholdMs,
  formatDuration,
} from "../sync-status";

const TTL = 24 * 60 * 60 * 1000;

function view(overrides: Partial<RegionSyncView> = {}): RegionSyncView {
  return {
    sigunguCd: "43750",
    regionName: "진천군",
    lastSyncedAt: "2026-12-05T02:00:00.000Z",
    nextAllowedAt: "2026-12-06T02:00:00.000Z",
    candidateCount: 31,
    reason: "cached",
    message: "최근 24시간 내 수집 완료",
    ...overrides,
  };
}

const at = (iso: string) => Date.parse(iso);

describe("수집 캐시 상태 문구", () => {
  it("남은 시간을 사람이 읽는 형태로 만든다", () => {
    expect(formatDuration(0)).toBe("0분");
    expect(formatDuration(40 * 1000)).toBe("40초");
    expect(formatDuration(12 * 60 * 1000)).toBe("12분");
    expect(formatDuration(3 * 60 * 60 * 1000)).toBe("3시간");
    expect(formatDuration(3 * 60 * 60 * 1000 + 20 * 60 * 1000)).toBe("3시간 20분");
    expect(formatDuration(Number.NaN)).toBe("0분");
  });

  it("캐시가 유효하면 남은 시간과 진행률을 보여 준다", () => {
    const window = cacheWindowOf({ view: view(), nowMs: at("2026-12-05T14:00:00.000Z"), ttlMs: TTL });
    expect(window.state).toBe("fresh");
    expect(window.runnable).toBe(false);
    expect(window.remainingText).toBe("12시간");
    expect(window.progress).toBeCloseTo(0.5, 2);
    expect(window.note).toContain("외부 API 호출 없음");
  });

  it("만료가 임박하면 따로 표시한다", () => {
    const threshold = expiringThresholdMs(TTL);
    expect(threshold).toBe(60 * 60 * 1000);
    const window = cacheWindowOf({ view: view(), nowMs: at("2026-12-06T01:30:00.000Z"), ttlMs: TTL });
    expect(window.state).toBe("expiring");
    expect(window.label).toBe(CACHE_STATE_LABEL.expiring);
    expect(window.remainingText).toBe("30분");
    expect(window.runnable).toBe(false);
  });

  it("캐시가 만료되면 바로 수집 가능으로 바꾼다", () => {
    const window = cacheWindowOf({ view: view(), nowMs: at("2026-12-06T05:00:00.000Z"), ttlMs: TTL });
    expect(window.state).toBe("expired");
    expect(window.runnable).toBe(true);
    expect(window.progress).toBe(1);
    expect(window.note).toContain("지금 새로 수집");
  });

  it("수집 이력이 없으면 처음 수집으로 안내한다", () => {
    const window = cacheWindowOf({
      view: view({ lastSyncedAt: null, nextAllowedAt: null, candidateCount: 0 }),
      nowMs: at("2026-12-06T05:00:00.000Z"),
      ttlMs: TTL,
    });
    expect(window.state).toBe("never");
    expect(window.runnable).toBe(true);
    expect(window.note).toContain("처음 수집");
  });

  it("실패 후 재시도 대기는 남은 시간과 원인을 보여 준다", () => {
    const window = cacheWindowOf({
      view: view({
        reason: "cooldown",
        nextAllowedAt: "2026-12-06T05:08:00.000Z",
        message: "최근 수집 실패 — 재시도 대기 중",
        lastError: "건축인허가 API 503",
      }),
      nowMs: at("2026-12-06T05:00:00.000Z"),
      ttlMs: TTL,
    });
    expect(window.state).toBe("cooldown");
    expect(window.runnable).toBe(false);
    expect(window.remainingText).toBe("8분");
    expect(window.note).toContain("8분 뒤");
    expect(window.note).toContain("건축인허가 API 503");
  });

  it("재시도 대기 시간이 지나면 다시 수집할 수 있다", () => {
    const window = cacheWindowOf({
      view: view({ reason: "cooldown", nextAllowedAt: "2026-12-06T04:58:00.000Z" }),
      nowMs: at("2026-12-06T05:00:00.000Z"),
      ttlMs: TTL,
    });
    expect(window.state).toBe("cooldown");
    expect(window.runnable).toBe(true);
  });

  it("다른 실행이 수집 중이면 기다리라고 안내한다", () => {
    const window = cacheWindowOf({
      view: view({ reason: "running", startedAt: "2026-12-06T04:59:00.000Z" }),
      nowMs: at("2026-12-06T05:00:00.000Z"),
      ttlMs: TTL,
    });
    expect(window.state).toBe("running");
    expect(window.runnable).toBe(false);
    expect(window.note).toContain("수집하고 있습니다");
  });

  it("락 시간을 넘긴 ‘수집 중’ 기록은 중단된 실행으로 보고 다시 수집할 수 있게 한다", () => {
    const window = cacheWindowOf({
      view: view({ reason: "running", startedAt: "2026-12-01T07:09:00.000Z" }),
      nowMs: at("2026-12-06T05:00:00.000Z"),
      ttlMs: TTL,
      lockMs: 3 * 60 * 1000,
    });
    expect(window.state).toBe("expired");
    expect(window.runnable).toBe(true);
    expect(window.label).toContain("이전 실행 중단");
    expect(window.note).toContain("끝나지 않은");
  });

  it("여러 시군구를 한 줄로 요약한다", () => {
    const nowMs = at("2026-12-06T05:00:00.000Z");
    const overview = collectionOverview(
      [
        view(), // 캐시 만료 (next 02:00)
        view({
          sigunguCd: "43770",
          regionName: "음성군",
          lastSyncedAt: "2026-12-05T20:00:00.000Z",
          nextAllowedAt: "2026-12-06T20:00:00.000Z",
        }),
        view({ sigunguCd: "43760", reason: "cooldown", nextAllowedAt: "2026-12-06T05:10:00.000Z" }),
      ],
      nowMs,
      TTL,
    );
    expect(overview.total).toBe(3);
    expect(overview.runnable).toBe(1);
    expect(overview.cached).toBe(1);
    expect(overview.blocked).toBe(1);
    expect(overview.failed).toBe(1);
    expect(overview.nextText).toBe("10분");
  });
});
