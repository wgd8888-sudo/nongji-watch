import { describe, expect, it } from "vitest";
import {
  AUTO_ENRICH_MAX_ROUNDS,
  MANUAL_ENRICH_MAX_ROUNDS,
  shouldAutoEnrich,
  shouldContinueEnrich,
} from "../enrich-auto";

describe("인접 농지 자동 이어 채우기 규칙", () => {
  it("파이프라인을 직접 실행해 수집했고 수집 대기 건이 남으면 자동으로 시작한다", () => {
    expect(shouldAutoEnrich({ executedRegionCount: 2, pendingFarmland: 62 })).toBe(true);
    expect(shouldAutoEnrich({ executedRegionCount: 1, pendingFarmland: 1 })).toBe(true);
  });

  it("캐시로 건너뛴 실행(수집 0곳)은 자동 호출하지 않는다 — 페이지를 열기만 해도 마찬가지", () => {
    expect(shouldAutoEnrich({ executedRegionCount: 0, pendingFarmland: 62 })).toBe(false);
    expect(shouldAutoEnrich({ executedRegionCount: 0, pendingFarmland: 0 })).toBe(false);
  });

  it("수집 대기 건이 없으면(또는 알 수 없으면) 자동 호출하지 않는다", () => {
    expect(shouldAutoEnrich({ executedRegionCount: 3, pendingFarmland: 0 })).toBe(false);
    expect(shouldAutoEnrich({ executedRegionCount: 3, pendingFarmland: null })).toBe(false);
    expect(shouldAutoEnrich({ executedRegionCount: 3, pendingFarmland: undefined })).toBe(false);
  });

  it("남은 건이 있고 이번 라운드에서 채웠으면 다음 라운드를 부른다", () => {
    expect(
      shouldContinueEnrich({ remaining: 18, processed: 44, pendingAfter: 18, round: 1, maxRounds: 12, stopped: false }),
    ).toBe(true);
  });

  it("무한 반복을 막는 정지 조건을 지킨다", () => {
    const base = { remaining: 18, processed: 44, pendingAfter: 18, round: 1, maxRounds: 12, stopped: false };
    expect(shouldContinueEnrich({ ...base, remaining: 0 })).toBe(false);
    expect(shouldContinueEnrich({ ...base, processed: 0 })).toBe(false);
    expect(shouldContinueEnrich({ ...base, pendingAfter: 0 })).toBe(false);
    expect(shouldContinueEnrich({ ...base, stopped: true })).toBe(false);
    expect(shouldContinueEnrich({ ...base, round: 12 })).toBe(false);
  });

  it("서버 남은 건수를 읽지 못해도 이번 라운드가 채웠으면 계속한다", () => {
    expect(
      shouldContinueEnrich({ remaining: 5, processed: 3, pendingAfter: null, round: 2, maxRounds: 12, stopped: false }),
    ).toBe(true);
  });

  it("자동 실행 라운드 상한은 수동보다 낮다 (과도한 호출 방지)", () => {
    expect(AUTO_ENRICH_MAX_ROUNDS).toBeLessThan(MANUAL_ENRICH_MAX_ROUNDS);
    expect(AUTO_ENRICH_MAX_ROUNDS).toBeGreaterThan(0);
  });
});
