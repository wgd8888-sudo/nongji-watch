import { beforeEach, describe, expect, it } from "vitest";
import {
  clearLegalDongCache,
  parseStanReginCdRows,
  resolveLegalDongsAsync,
  rowsToLegalDongs,
} from "../config/bjdong-dynamic";

/** 행정안전부 법정동코드 조회 서비스(StanReginCd) 응답과 같은 형태의 샘플 */
function stanPayload(rows: { region_cd: string; locatadd_nm: string }[]): string {
  return JSON.stringify({
    StanReginCd: [
      { head: [{ totalCount: String(rows.length), numOfRows: "100", pageNo: "1" }] },
      { row: rows.map((row) => ({ ...row, sido_cd: row.region_cd.slice(0, 2) })) },
    ],
  });
}

const JEUNGPYEONG_ROWS = [
  { region_cd: "4374500000", locatadd_nm: "충청북도 증평군" },
  { region_cd: "4374525000", locatadd_nm: "충청북도 증평군 증평읍" },
  { region_cd: "4374525021", locatadd_nm: "충청북도 증평군 증평읍 연탄리" },
  { region_cd: "4374525022", locatadd_nm: "충청북도 증평군 증평읍 대동리" },
  { region_cd: "4374531000", locatadd_nm: "충청북도 증평군 도안면" },
  { region_cd: "4374531021", locatadd_nm: "충청북도 증평군 도안면 도당리" },
  // 다른 시군구 행 — 코드로 걸러져야 한다.
  { region_cd: "4375025000", locatadd_nm: "충청북도 진천군 진천읍" },
];

describe("법정동 동적 조회 (공공데이터포털 StanReginCd)", () => {
  beforeEach(() => clearLegalDongCache());

  it("진천·음성은 정적 목록을 그대로 쓰고 외부 호출을 하지 않는다", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return "";
    };
    const jincheon = await resolveLegalDongsAsync("43750", { apiKey: "key", fetcher });
    expect(jincheon.source).toBe("static");
    expect(jincheon.estimated).toBe(false);
    expect(jincheon.dongs).toHaveLength(90);

    const eumseong = await resolveLegalDongsAsync("43770", { apiKey: "key", fetcher });
    expect(eumseong.source).toBe("static");
    expect(eumseong.dongs).toHaveLength(124);
    expect(calls).toBe(0);
  });

  it("응답에서 해당 시군구의 읍·면·동과 리만 뽑아 리에 상위 읍·면을 붙인다", async () => {
    const rows = parseStanReginCdRows(stanPayload(JEUNGPYEONG_ROWS));
    expect(rows.length).toBe(7);

    const dongs = rowsToLegalDongs(rows, "43745");
    expect(dongs.map((dong) => dong.code)).toEqual(["25000", "25021", "25022", "31000", "31021"]);
    expect(dongs.find((dong) => dong.code === "25000")).toMatchObject({ name: "증평읍" });
    expect(dongs.find((dong) => dong.code === "25021")).toMatchObject({
      name: "연탄리",
      parent: "증평읍",
    });
    expect(dongs.find((dong) => dong.code === "31021")).toMatchObject({
      name: "도당리",
      parent: "도안면",
    });
  });

  it("정적 목록에 없는 시군구를 동적 조회하고 메모리에 캐시한다", async () => {
    let calls = 0;
    const urls: string[] = [];
    const fetcher = async (url: string) => {
      calls += 1;
      urls.push(url);
      return stanPayload(JEUNGPYEONG_ROWS);
    };

    const first = await resolveLegalDongsAsync("43745", {
      apiKey: "test-key",
      fetcher,
      searchName: "충청북도 증평군",
    });
    expect(first.source).toBe("publicdata");
    expect(first.estimated).toBe(false);
    expect(first.dongs).toHaveLength(5);
    expect(first.note).toContain("5곳");
    expect(calls).toBeGreaterThan(0);
    expect(urls[0]).toContain("StanReginCd");
    expect(urls[0]).toContain("locatadd_nm=");
    expect(urls[0]).toContain("ServiceKey=test-key");

    const second = await resolveLegalDongsAsync("43745", {
      apiKey: "test-key",
      fetcher,
      searchName: "충청북도 증평군",
    });
    expect(second).toEqual(first);
    expect(calls).toBe(urls.length); // 캐시 hit → 추가 호출 없음
  });

  it("키가 없거나 호출이 실패하면 표준 코드 슬롯 추정으로 떨어진다", async () => {
    const noKey = await resolveLegalDongsAsync("43745", { searchName: "충청북도 증평군" });
    expect(noKey.source).toBe("estimated");
    expect(noKey.estimated).toBe(true);
    expect(noKey.dongs.length).toBeGreaterThan(0);
    expect(noKey.note).toContain("DATA_GO_KR_API_KEY");

    clearLegalDongCache();
    const failing = await resolveLegalDongsAsync("43745", {
      apiKey: "test-key",
      searchName: "충청북도 증평군",
      fetcher: async () => {
        throw new Error("HTTP 500");
      },
    });
    expect(failing.source).toBe("estimated");
    expect(failing.dongs[0].code).toMatch(/^\d{5}$/);
  });

  it("시도 명칭이 원천과 달라 전체 이름으로 못 찾으면 시군구 이름으로 다시 시도한다", async () => {
    const seen: string[] = [];
    const fetcher = async (url: string) => {
      const name = decodeURIComponent(/locatadd_nm=([^&]*)/.exec(url)?.[1] ?? "").replace(/\+/g, " ");
      seen.push(name);
      // 전체 이름("어떤도 증평군")으로는 0건, "증평군"으로는 정상 응답
      return name.includes(" ") ? stanPayload([]) : stanPayload(JEUNGPYEONG_ROWS);
    };
    const result = await resolveLegalDongsAsync("43745", {
      apiKey: "test-key",
      searchName: "어떤도 증평군",
      fetcher,
    });
    expect(result.source).toBe("publicdata");
    expect(result.dongs.length).toBe(5);
    expect(seen[0]).toBe("어떤도 증평군");
    expect(seen).toContain("증평군");
  });

  it("시군구 이름이 시도와 겹치는 곳(세종)은 시도 이름으로 다시 시도한다", async () => {
    const seen: string[] = [];
    const fetcher = async (url: string) => {
      const name = decodeURIComponent(/locatadd_nm=([^&]*)/.exec(url)?.[1] ?? "").replace(/\+/g, " ");
      seen.push(name);
      if (name !== "세종특별자치시") return stanPayload([]);
      return stanPayload([
        { region_cd: "3611010100", locatadd_nm: "세종특별자치시 반곡동" },
        { region_cd: "3611031000", locatadd_nm: "세종특별자치시 조치원읍" },
        { region_cd: "3611031021", locatadd_nm: "세종특별자치시 조치원읍 원동" },
      ]);
    };
    const result = await resolveLegalDongsAsync("36110", {
      apiKey: "test-key",
      searchName: "세종특별자치시 세종시",
      sido: "세종특별자치시",
      fetcher,
    });
    expect(result.source).toBe("publicdata");
    expect(result.dongs.map((dong) => dong.name)).toEqual(["반곡동", "조치원읍", "원동"]);
    expect(result.dongs.find((dong) => dong.code === "31021")?.parent).toBe("조치원읍");
    expect(seen).toContain("세종특별자치시");
  });

  it("이름을 모르면 동적 조회를 시도하지 않고 추정으로 둔다", async () => {
    let calls = 0;
    const result = await resolveLegalDongsAsync("43745", {
      apiKey: "test-key",
      fetcher: async () => {
        calls += 1;
        return stanPayload(JEUNGPYEONG_ROWS);
      },
    });
    expect(calls).toBe(0);
    expect(result.source).toBe("estimated");
  });

  it("JSON이 아니거나 다른 형식이면 빈 목록으로 본다", () => {
    expect(parseStanReginCdRows("<html>error</html>")).toEqual([]);
    expect(parseStanReginCdRows("{}")).toEqual([]);
    // 표준 data.go.kr(response/body/items) 형식도 region_cd가 있으면 읽는다.
    const standard = JSON.stringify({
      response: { body: { items: { item: [{ region_cd: "4374525000", locatadd_nm: "충청북도 증평군 증평읍" }] } } },
    });
    expect(parseStanReginCdRows(standard)).toEqual([
      { regionCode: "4374525000", fullName: "충청북도 증평군 증평읍", name: "증평읍" },
    ]);
  });
});
