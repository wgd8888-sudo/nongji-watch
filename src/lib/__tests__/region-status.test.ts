import { describe, expect, it } from "vitest";
import type { RegionSyncView } from "../types";
import {
  buildRegionSyncRows,
  candidateCountsByRegion,
  emptyRegionNoteText,
  ensureRegionInRun,
  ensureRegionSelected,
  regionChipNoteOf,
  regionSummaryText,
  runnableRegionCodes,
  visibleRegionRows,
} from "../region-status";

const TTL = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-09T02:00:00.000Z");

function view(overrides: Partial<RegionSyncView> = {}): RegionSyncView {
  return {
    sigunguCd: "43750",
    regionName: "진천군",
    lastSyncedAt: "2026-12-08T02:00:00.000Z",
    nextAllowedAt: "2026-12-09T02:00:00.000Z",
    candidateCount: 31,
    reason: "cached",
    message: "최근 24시간 내 수집 완료",
    ...overrides,
  };
}

const OPTIONS = [
  { code: "43750", name: "진천군", sido: "충청북도" },
  { code: "43770", name: "음성군", sido: "충청북도" },
  { code: "11500", name: "강서구", sido: "서울특별시" },
];

describe("지역 칩·수집 상태 동기화", () => {
  it("후보 목록을 시군구별로 센다 (빈 코드는 버린다)", () => {
    const counts = candidateCountsByRegion([
      { sigunguCode: "43750" },
      { sigunguCode: "43750" },
      { sigunguCode: "43770" },
      { sigunguCode: "" },
      { sigunguCode: "  " },
    ]);
    expect(counts).toEqual({ "43750": 2, "43770": 1 });
  });

  it("캐시 상태를 지역 칩의 짧은 문구로 바꾼다", () => {
    const fresh = buildRegionSyncRows({
      syncRegions: [view({ nextAllowedAt: "2026-12-09T08:00:00.000Z" })],
      options: OPTIONS,
      selected: [],
      candidateCounts: { "43750": 31 },
      nowMs: NOW,
      ttlMs: TTL,
    });
    const jincheon = fresh.rows.find((row) => row.code === "43750");
    expect(jincheon?.window?.state).toBe("fresh");
    expect(jincheon?.chipNote).toBe("6시간 남음");

    // 수집 기록이 없는 지역은 ‘후보 0’이 아니라 ‘수집 전’으로 보여 준다.
    const never = fresh.rows.find((row) => row.code === "11500");
    expect(never?.window).toBeNull();
    expect(never?.chipNote).toBe("수집 전");
    expect(never?.trace).toBe(false);

    expect(regionChipNoteOf(null, true)).toBe("수집 전");
    expect(regionChipNoteOf(null, false)).toBe("수집 전");
  });

  it("후보 0건 + 수집 기록이 남은 이전 지역을 흔적(trace)으로 구분한다", () => {
    const summary = buildRegionSyncRows({
      syncRegions: [
        view(),
        view({ sigunguCd: "43770", regionName: "음성군", lastSyncedAt: "2026-12-07T02:00:00.000Z" }),
        view({
          sigunguCd: "11500",
          regionName: "강서구",
          lastSyncedAt: null,
          nextAllowedAt: null,
          candidateCount: 0,
          reason: "running",
          startedAt: "2026-12-01T02:00:00.000Z",
        }),
      ],
      options: OPTIONS,
      selected: [],
      candidateCounts: { "43750": 31, "43770": 42 },
      nowMs: NOW,
      ttlMs: TTL,
    });

    const gangseo = summary.rows.find((row) => row.code === "11500");
    expect(gangseo?.empty).toBe(true);
    expect(gangseo?.trace).toBe(true);
    // 3분 락을 넘긴 ‘수집 중’ 기록은 중단된 실행으로 보고 다시 수집 가능으로 보여 준다.
    expect(gangseo?.window?.state).toBe("expired");
    expect(gangseo?.window?.runnable).toBe(true);
    expect(summary.traceCount).toBe(1);
    expect(summary.emptyCount).toBe(1);
  });

  it("정렬: 선택 지역 → 후보 많은 지역 → 후보 0건 지역", () => {
    const summary = buildRegionSyncRows({
      syncRegions: [view(), view({ sigunguCd: "43770", regionName: "음성군" })],
      options: OPTIONS,
      selected: ["43750"],
      candidateCounts: { "43750": 31, "43770": 42 },
      nowMs: NOW,
      ttlMs: TTL,
    });
    expect(summary.rows.map((row) => row.code)).toEqual(["43750", "43770", "11500"]);
    expect(summary.rows[0].selected).toBe(true);
    expect(summary.selectedCount).toBe(1);
    expect(summary.selectedCandidates).toBe(31);
  });

  it("선택이 없으면 전체 후보 수를, 있으면 선택 지역 후보 수를 요약한다", () => {
    const base = {
      syncRegions: [view()],
      options: OPTIONS,
      candidateCounts: { "43750": 31, "43770": 42 },
      nowMs: NOW,
      ttlMs: TTL,
    };
    const all = buildRegionSyncRows({ ...base, selected: [] });
    expect(regionSummaryText(all)).toContain("전체 3곳");
    expect(regionSummaryText(all)).toContain("후보 73건");

    const picked = buildRegionSyncRows({ ...base, selected: ["43770"] });
    expect(regionSummaryText(picked)).toContain("선택 1곳");
    expect(regionSummaryText(picked)).toContain("후보 42건");
  });

  it("선택 지역 중 지금 수집 가능한 곳만 코드로 뽑는다", () => {
    const summary = buildRegionSyncRows({
      syncRegions: [
        view({ nextAllowedAt: "2026-12-09T08:00:00.000Z" }),
        view({ sigunguCd: "43770", regionName: "음성군", nextAllowedAt: "2026-12-08T20:00:00.000Z" }),
      ],
      options: OPTIONS,
      selected: ["43750", "43770"],
      candidateCounts: { "43750": 31, "43770": 42 },
      nowMs: NOW,
      ttlMs: TTL,
    });
    expect(runnableRegionCodes(summary.rows, { selectedOnly: true })).toEqual(["43770"]);
    // 수집 기록이 없는 지역은 ‘수집 가능’으로 세지 않는다(한 번도 돌려 보지 않은 지역).
    expect(runnableRegionCodes(summary.rows)).toEqual(["43770"]);
  });

  it("후보 0건 흔적은 화면에서만 숨긴다 — 후보 있는 지역·수집 전 지역은 남는다", () => {
    const summary = buildRegionSyncRows({
      syncRegions: [
        view(),
        view({ sigunguCd: "28170", regionName: "계양구", lastSyncedAt: null, candidateCount: 0 }),
      ],
      options: [...OPTIONS, { code: "28170", name: "계양구" }, { code: "43720", name: "보은군" }],
      selected: [],
      candidateCounts: { "43750": 31 },
      nowMs: NOW,
      ttlMs: TTL,
    });
    const visible = visibleRegionRows(summary.rows).map((row) => row.code);
    expect(visible).toContain("43750");
    expect(visible).not.toContain("28170");
    // 아직 수집하지 않은 설정 지역은 ‘후보 0건 흔적’이 아니므로 칩에 남는다.
    expect(visible).toContain("43720");
    expect(visibleRegionRows(summary.rows, { showTraces: true })).toHaveLength(summary.rows.length);
  });

  it("지역을 수집하면 목록 필터에도 더한다 (전체 보기면 그대로)", () => {
    expect(ensureRegionSelected([], "43770")).toEqual([]);
    expect(ensureRegionSelected(["43750"], "43770")).toEqual(["43750", "43770"]);
    expect(ensureRegionSelected(["43750"], "43750")).toEqual(["43750"]);
    expect(ensureRegionSelected(["43750"], "  ")).toEqual(["43750"]);
  });

  it("지역별 수집이 다른 실행 지역을 지우지 않는다", () => {
    expect(ensureRegionInRun(["43750"], "43770")).toEqual(["43750", "43770"]);
    expect(ensureRegionInRun(["43750"], "43750")).toEqual(["43750"]);
    expect(ensureRegionInRun(["43750"], "")).toEqual(["43750"]);
  });

  it("후보 0건 지역 안내는 ‘기록은 지우지 않는다’를 분명히 적는다", () => {
    expect(emptyRegionNoteText(0)).toBe("");
    const text = emptyRegionNoteText(2);
    expect(text).toContain("후보 0건 지역 2곳");
    expect(text).toContain("지우지 않고");
  });
});
