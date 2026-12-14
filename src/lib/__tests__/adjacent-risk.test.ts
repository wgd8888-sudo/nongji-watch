import { describe, expect, it } from "vitest";
import {
  ADJACENT_FILTER_OPTIONS,
  ADJACENT_LARGE_M2,
  ADJACENT_NEAR_M,
  adjacentFilterCounts,
  adjacentFilterLabelOf,
  adjacentFilterTagOf,
  adjacentProfileOf,
  adjacentProfileText,
  adjacentProfileTitle,
  adjacentRiskFactsOf,
  adjacentRiskText,
  matchesAdjacentFilter,
  parseAdjacentFilter,
} from "../adjacent-risk";
import type { Candidate, FarmlandParcel } from "../types";

function parcel(overrides: Partial<FarmlandParcel> = {}): FarmlandParcel {
  return {
    pnu: "4375025330101060002",
    legalDongCode: "4375025330",
    legalDongName: "용몽리",
    jibun: "106-2",
    jimok: "전",
    areaM2: 1200,
    distanceM: 12.5,
    sourceStatus: "verified",
    ...overrides,
  };
}

function candidate(farmlands: FarmlandParcel[]): Pick<Candidate, "farmlands"> {
  return { farmlands };
}

describe("인접 농지 정황 계산", () => {
  it("빈 배열·잘못된 값은 안전하게 0으로 센다", () => {
    const empty = adjacentProfileOf(candidate([]));
    expect(empty.total).toBe(0);
    expect(empty.nearestM).toBeNull();
    expect(empty.near).toBe(false);
    expect(empty.touching).toBe(false);
    expect(empty.largeCount).toBe(0);
    expect(empty.areaM2).toBe(0);

    const broken = adjacentProfileOf({
      farmlands: [
        parcel({ areaM2: Number.NaN, distanceM: Number.NaN }),
        parcel({ areaM2: -50, distanceM: -3 }),
      ],
    } as unknown as Pick<Candidate, "farmlands">);
    expect(broken.total).toBe(2);
    expect(broken.areaM2).toBe(0);
    expect(broken.nearestM).toBeNull();
    expect(broken.near).toBe(false);
  });

  it("farmlands 가 없는 옛 문서도 안전하게 처리한다", () => {
    expect(adjacentProfileOf({} as Pick<Candidate, "farmlands">).total).toBe(0);
    expect(adjacentProfileOf(null).total).toBe(0);
    expect(adjacentProfileOf(undefined).total).toBe(0);
  });

  it("지목별 수·면적·최근접 거리·최대 필지·대규모 수를 센다", () => {
    const profile = adjacentProfileOf(
      candidate([
        parcel({ pnu: "a", jimok: "전", areaM2: 500, distanceM: 3 }),
        parcel({ pnu: "b", jimok: "전", areaM2: 1500, distanceM: 18 }),
        parcel({ pnu: "c", jimok: "답", areaM2: 800, distanceM: 8 }),
        parcel({ pnu: "d", jimok: "과", areaM2: 2400, distanceM: 25 }),
      ]),
    );

    expect(profile.total).toBe(4);
    expect(profile.jeon).toBe(2);
    expect(profile.dap).toBe(1);
    expect(profile.gwa).toBe(1);
    expect(profile.areaM2).toBe(5200);
    expect(profile.jeonAreaM2).toBe(2000);
    expect(profile.nearestM).toBe(3);
    expect(profile.jeonNearestM).toBe(3);
    expect(profile.largestM2).toBe(2400);
    expect(profile.largeCount).toBe(2);
    expect(profile.near).toBe(true);
    expect(profile.touching).toBe(false);
  });

  it("최근접 0m는 경계 맞닿음으로 본다(소수 오차 허용)", () => {
    const touching = adjacentProfileOf(candidate([parcel({ distanceM: 0 })]));
    expect(touching.touching).toBe(true);
    expect(touching.near).toBe(true);

    const rounded = adjacentProfileOf(candidate([parcel({ distanceM: 0.4 })]));
    expect(rounded.touching).toBe(true);

    const slightlyOff = adjacentProfileOf(candidate([parcel({ distanceM: 1.2 })]));
    expect(slightlyOff.touching).toBe(false);
    expect(slightlyOff.near).toBe(true);
  });

  it("10m 경계값은 초근접에 포함하고 10m를 넘으면 제외한다", () => {
    expect(adjacentProfileOf(candidate([parcel({ distanceM: ADJACENT_NEAR_M })])).near).toBe(true);
    expect(adjacentProfileOf(candidate([parcel({ distanceM: ADJACENT_NEAR_M + 0.1 })])).near).toBe(false);
  });

  it("1,000㎡ 경계값은 대규모에 포함한다", () => {
    expect(adjacentProfileOf(candidate([parcel({ areaM2: ADJACENT_LARGE_M2 })])).largeCount).toBe(1);
    expect(adjacentProfileOf(candidate([parcel({ areaM2: ADJACENT_LARGE_M2 - 1 })])).largeCount).toBe(0);
  });

  it("면적 합계는 소수 한 자리로 반올림한다", () => {
    const profile = adjacentProfileOf(
      candidate([parcel({ areaM2: 100.04 }), parcel({ pnu: "b", areaM2: 200.06 })]),
    );
    expect(profile.areaM2).toBe(300.1);
  });
});

describe("인접 농지 필터", () => {
  const jeonFar = candidate([parcel({ jimok: "전", areaM2: 300, distanceM: 22 })]);
  const dapNear = candidate([parcel({ jimok: "답", areaM2: 3200, distanceM: 0 })]);
  const jeonNearLarge = candidate([parcel({ jimok: "전", areaM2: 1600, distanceM: 4 })]);
  const noLand = candidate([]);

  it("필터가 없으면 모두 통과한다", () => {
    for (const item of [jeonFar, dapNear, jeonNearLarge, noLand]) {
      expect(matchesAdjacentFilter(item, null)).toBe(true);
      expect(matchesAdjacentFilter(item, undefined)).toBe(true);
    }
  });

  it("전(밭) 인접: 전이 있는 후보만 (멀어도 포함)", () => {
    expect(matchesAdjacentFilter(jeonFar, "jeon")).toBe(true);
    expect(matchesAdjacentFilter(jeonNearLarge, "jeon")).toBe(true);
    expect(matchesAdjacentFilter(dapNear, "jeon")).toBe(false);
    expect(matchesAdjacentFilter(noLand, "jeon")).toBe(false);
  });

  it("경계 10m 이내: 경계에 맞닿거나 10m 안에 필지가 있는 후보만", () => {
    expect(matchesAdjacentFilter(dapNear, "near")).toBe(true);
    expect(matchesAdjacentFilter(jeonNearLarge, "near")).toBe(true);
    expect(matchesAdjacentFilter(jeonFar, "near")).toBe(false);
    expect(matchesAdjacentFilter(noLand, "near")).toBe(false);
  });

  it("대규모: 1,000㎡ 이상 필지가 있는 후보만", () => {
    expect(matchesAdjacentFilter(dapNear, "large")).toBe(true);
    expect(matchesAdjacentFilter(jeonNearLarge, "large")).toBe(true);
    expect(matchesAdjacentFilter(jeonFar, "large")).toBe(false);
    expect(matchesAdjacentFilter(noLand, "large")).toBe(false);
  });

  it("필터 값을 해석하고 모르는 값은 전체(null)로 둔다", () => {
    expect(parseAdjacentFilter("jeon")).toBe("jeon");
    expect(parseAdjacentFilter(" NEAR ")).toBe("near");
    expect(parseAdjacentFilter("large")).toBe("large");
    expect(parseAdjacentFilter("all")).toBeNull();
    expect(parseAdjacentFilter("")).toBeNull();
    expect(parseAdjacentFilter(null)).toBeNull();
    expect(parseAdjacentFilter(undefined)).toBeNull();
  });

  it("필터별 후보 수를 한 번에 센다", () => {
    const counts = adjacentFilterCounts([jeonFar, dapNear, jeonNearLarge, noLand]);
    expect(counts).toEqual({ jeon: 2, near: 2, large: 2 });
  });

  it("옵션 라벨·파일 꼬리표를 준다", () => {
    expect(ADJACENT_FILTER_OPTIONS.map((option) => option.value)).toEqual(["jeon", "near", "large"]);
    expect(adjacentFilterLabelOf("jeon")).toBe("전(밭)");
    expect(adjacentFilterLabelOf("near")).toBe("경계 10m 이내");
    expect(adjacentFilterLabelOf("large")).toBe("대규모 1,000㎡↑");
    expect(adjacentFilterLabelOf(null)).toBeNull();
    expect(adjacentFilterTagOf("jeon")).toBe("전인접");
    expect(adjacentFilterTagOf("near")).toBe("경계10m");
    expect(adjacentFilterTagOf("large")).toBe("대규모");
    expect(adjacentFilterTagOf(null)).toBeNull();
  });
});

describe("인접 농지 정황 표기", () => {
  it("정황 한 줄 요약", () => {
    expect(adjacentProfileText(adjacentProfileOf(candidate([])))).toBe("인접 필지 없음");

    const profile = adjacentProfileOf(
      candidate([
        parcel({ pnu: "a", jimok: "전", areaM2: 2340, distanceM: 0 }),
        parcel({ pnu: "b", jimok: "답", areaM2: 100, distanceM: 12 }),
        parcel({ pnu: "c", jimok: "답", areaM2: 100, distanceM: 14 }),
      ]),
    );
    expect(adjacentProfileText(profile)).toBe("필지 3곳 · 전 1곳 · 경계 맞닿음 · 최대 2,340㎡");
  });

  it("경계가 아니면 최근접 거리를 보여 준다", () => {
    const profile = adjacentProfileOf(candidate([parcel({ jimok: "답", areaM2: 900, distanceM: 7.6 })]));
    expect(adjacentProfileText(profile)).toBe("필지 1곳 · 최근접 8m · 최대 900㎡");
  });

  it("위험 정황만 짧게 (없으면 null)", () => {
    expect(adjacentRiskText(adjacentProfileOf(candidate([])))).toBeNull();
    expect(adjacentRiskText(adjacentProfileOf(candidate([parcel({ jimok: "답", areaM2: 200, distanceM: 20 })])))).toBeNull();

    expect(
      adjacentRiskText(
        adjacentProfileOf(
          candidate([
            parcel({ pnu: "a", jimok: "전", areaM2: 1600, distanceM: 0 }),
            parcel({ pnu: "b", jimok: "답", areaM2: 1200, distanceM: 6 }),
          ]),
        ),
      ),
    ).toBe("경계 맞닿음 · 전 1곳 · 대규모 2곳");

    expect(
      adjacentRiskText(adjacentProfileOf(candidate([parcel({ jimok: "답", areaM2: 500, distanceM: 6 })]))),
    ).toBe("초근접 6m");
  });

  it("경계에 맞닿은·10m 이내 필지 수와 그중 전 수를 센다", () => {
    const profile = adjacentProfileOf(
      candidate([
        parcel({ pnu: "a", jimok: "전", areaM2: 300, distanceM: 0 }),
        parcel({ pnu: "b", jimok: "전", areaM2: 900, distanceM: 0.3 }),
        parcel({ pnu: "c", jimok: "답", areaM2: 200, distanceM: 4 }),
        parcel({ pnu: "d", jimok: "답", areaM2: 200, distanceM: 30 }),
      ]),
    );
    expect(profile.touchingCount).toBe(2);
    expect(profile.touchingJeon).toBe(2);
    expect(profile.nearCount).toBe(3);

    const none = adjacentProfileOf(candidate([]));
    expect(none.touchingCount).toBe(0);
    expect(none.nearCount).toBe(0);
  });

  it("현장 리포트용 구체 수치 줄을 만든다", () => {
    expect(adjacentRiskFactsOf(adjacentProfileOf(candidate([])))).toEqual([]);

    const facts = adjacentRiskFactsOf(
      adjacentProfileOf(
        candidate([
          parcel({ pnu: "a", jimok: "전", areaM2: 1600, distanceM: 0 }),
          parcel({ pnu: "b", jimok: "전", areaM2: 500.5, distanceM: 0.2 }),
          parcel({ pnu: "c", jimok: "답", areaM2: 2400, distanceM: 6 }),
        ]),
      ),
    );
    expect(facts[0]).toBe("경계에 맞닿은 인접 필지 2곳 (그중 전 2곳)");
    expect(facts[1]).toBe("전(밭) 2곳 · 합계 2,100.5㎡");
    expect(facts[2]).toBe("1,000㎡ 이상 큰 필지 2곳 (최대 2,400㎡)");

    const nearOnly = adjacentRiskFactsOf(
      adjacentProfileOf(candidate([parcel({ jimok: "답", areaM2: 500, distanceM: 6.4 })])),
    );
    expect(nearOnly[0]).toBe("경계 10m 이내 인접 필지 1곳 (최근접 6m)");
  });

  it("자세한 정황 제목", () => {
    expect(adjacentProfileTitle(adjacentProfileOf(candidate([])))).toContain("필지가 없습니다");

    const profile = adjacentProfileOf(
      candidate([
        parcel({ pnu: "a", jimok: "전", areaM2: 1600, distanceM: 4 }),
        parcel({ pnu: "b", jimok: "답", areaM2: 1200, distanceM: 11 }),
      ]),
    );
    const title = adjacentProfileTitle(profile);
    expect(title).toContain("인접 2필지 (전 1 · 답 1 · 과 0)");
    expect(title).toContain("합계 2,800.0㎡");
    expect(title).toContain("최근접 4m (10m 이내)");
    expect(title).toContain("전 최근접 4m");
    expect(title).toContain("최대 필지 1,600㎡");
    expect(title).toContain("1,000㎡↑ 2곳");
  });
});
