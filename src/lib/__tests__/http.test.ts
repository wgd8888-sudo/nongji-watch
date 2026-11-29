import { describe, expect, it } from "vitest";
import { RateLimiter } from "../http";

describe("호출 간격 리미터", () => {
  it("동시에 몰려도 호출 간격을 지킨다", async () => {
    const limiter = new RateLimiter(40);
    const startedAt = Date.now();
    await Promise.all([limiter.wait(), limiter.wait(), limiter.wait()]);
    // 세 번의 슬롯은 최소 2번의 간격(80ms) 이상 벌어진다.
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(70);
  });

  it("순차 호출은 간격만큼 기다린다", async () => {
    const limiter = new RateLimiter(30);
    const startedAt = Date.now();
    for (let i = 0; i < 3; i += 1) await limiter.wait();
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(50);
  });
});
