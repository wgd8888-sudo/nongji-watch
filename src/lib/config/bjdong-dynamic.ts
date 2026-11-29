/**
 * 정적 목록에 없는 시군구의 법정동(읍·면·동·리) 코드를 동적으로 조회한다.
 *
 * 진천군(43750)·음성군(43770)은 `bjdong.ts`의 정적 214건을 그대로 쓰고(빠르고 정확),
 * 그 외 시군구는 공공데이터포털 "행정안전부_법정동코드 조회 서비스(StanReginCd)"에서
 * 해당 시군구의 읍·면·동·리 코드를 받아 온다. (DATA_GO_KR_API_KEY, 추가 과금 없음)
 *
 * 응답 형식이 표준 data.go.kr(response/header/body)와 달리
 * `{"StanReginCd":[{"head":[...]},{"row":[...]}]}` 형태이므로, JSON 트리에서
 * `region_cd` 를 가진 객체를 모두 모아 해석한다. (형식이 바뀌어도 동작하도록)
 *
 * 조회 결과는 프로세스 메모리에 캐시한다(성공 24시간, 실패 10분).
 * 어디까지나 "시군구 코드 → 법정동 코드 목록" 공개 데이터이며, 요청당 1~2회 호출이다.
 */
import { fetchText } from "../http";
import { LEGAL_DONGS, resolveLegalDongs, type DongResolution, type LegalDong } from "./bjdong";

const STAN_REGIN_CD_URL = "https://apis.data.go.kr/1741000/StanReginCd/getStanReginCdList";

/** locatadd_div: 3=읍·면·동, 4=리 */
const DIV_DONG = "3";
const DIV_RI = "4";

const SUCCESS_TTL_MS = 24 * 60 * 60 * 1000;
const FAILURE_TTL_MS = 10 * 60 * 1000;
const MAX_PAGES = 5;
const NUM_OF_ROWS = 100;

export type DongSource = "static" | "publicdata" | "estimated";

export interface LegalDongResolution extends DongResolution {
  source: DongSource;
  /** 화면·로그에 남길 짧은 설명 */
  note?: string;
}

interface CacheEntry {
  resolution: LegalDongResolution;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

function normalizeSigungu(sigunguCd: string): string {
  return String(sigunguCd ?? "").replace(/[^0-9]/g, "").slice(0, 5);
}

/** 테스트·진단용 캐시 초기화 */
export function clearLegalDongCache(): void {
  cache.clear();
}

interface StanRow {
  regionCode: string;
  fullName: string;
  name: string;
}

function rowFromObject(raw: Record<string, unknown>): StanRow | null {
  const codeKeys = ["region_cd", "regionCd", "regionCode"];
  let regionCode = "";
  for (const key of codeKeys) {
    const value = raw[key];
    if (value !== undefined && value !== null) {
      regionCode = String(value).replace(/[^0-9]/g, "");
      if (regionCode.length >= 10) break;
    }
  }
  if (regionCode.length < 10) return null;

  const fullName = String(raw.locatadd_nm ?? raw.locataddNm ?? raw.locallow_nm ?? "").trim();
  const name = fullName.split(/\s+/).filter(Boolean).pop() ?? "";
  return { regionCode: regionCode.slice(0, 10), fullName, name };
}

/** 법정동코드 조회 서비스 응답(JSON)에서 시군구 코드 행을 모은다. */
export function parseStanReginCdRows(text: string): StanRow[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }

  const rows: StanRow[] = [];
  const seen = new Set<unknown>();
  const walk = (node: unknown): void => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const record = node as Record<string, unknown>;
    const row = rowFromObject(record);
    if (row) rows.push(row);
    for (const value of Object.values(record)) {
      if (value && typeof value === "object") walk(value);
    }
  };
  walk(parsed);
  return rows;
}

/**
 * 시군구 코드 + 이름으로 법정동 행을 조회한다. 실패하면 null.
 * 이름은 "충청북도 증평군" → "증평군" 순으로 다시 시도해, 시도 명칭이 원천과 달라도 찾도록 한다.
 */
async function fetchStanReginCd(
  sigunguCd: string,
  apiKey: string,
  names: string[],
  fetcher: (url: string) => Promise<string>,
): Promise<StanRow[] | null> {
  const collected: StanRow[] = [];
  let called = 0;

  const fetchPage = async (name: string, div: string, page: number): Promise<StanRow[] | null> => {
    const params = new URLSearchParams({
      ServiceKey: apiKey,
      pageNo: String(page),
      numOfRows: String(NUM_OF_ROWS),
      type: "json",
      locatadd_div: div,
      locatadd_nm: name,
    });
    try {
      const text = await fetcher(`${STAN_REGIN_CD_URL}?${params.toString()}`);
      called += 1;
      return parseStanReginCdRows(text);
    } catch {
      return null;
    }
  };

  for (const name of names) {
    for (const div of [DIV_DONG, DIV_RI]) {
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const rows = await fetchPage(name, div, page);
        if (rows === null) break;
        if (rows.length === 0) break;

        collected.push(
          ...rows.filter((row) => row.regionCode.slice(0, 5) === sigunguCd && row.name.length > 0),
        );

        // 이 페이지가 가득 차지 않았으면 마지막 페이지다.
        if (rows.length < NUM_OF_ROWS) break;
      }
    }
    if (collected.length > 0) break;
  }

  if (collected.length === 0 && called === 0) return null;
  return collected;
}

/** 수집한 법정동 행 → 순회용 LegalDong[] (읍·면·동 + 리, 리에는 parent 부여) */
export function rowsToLegalDongs(rows: StanRow[], sigunguCd: string): LegalDong[] {
  const byCode = new Map<string, LegalDong>();

  for (const row of rows) {
    if (row.regionCode.slice(0, 5) !== sigunguCd) continue;
    const bjdongCd = row.regionCode.slice(5, 10);
    if (bjdongCd === "00000") continue; // 시군구 자체 행
    if (!row.name) continue;
    const existing = byCode.get(bjdongCd);
    if (existing) {
      // 같은 코드가 여러 번 오면 한글 이름(코드 문자열이 아닌 값)을 우선한다.
      if (existing.name === bjdongCd) existing.name = row.name;
      continue;
    }
    byCode.set(bjdongCd, { code: bjdongCd, name: row.name });
  }

  const parentName = new Map<string, string>();
  for (const dong of byCode.values()) {
    if (dong.code.slice(3, 5) === "00") parentName.set(dong.code.slice(0, 3), dong.name);
  }
  for (const dong of byCode.values()) {
    if (dong.code.slice(3, 5) !== "00") {
      const parent = parentName.get(dong.code.slice(0, 3));
      if (parent) dong.parent = parent;
    }
  }

  return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/**
 * 시군구 코드로 순회할 법정동을 결정한다.
 * 정적 목록 → 공공데이터포털 동적 조회 → 표준 슬롯 추정 순으로 시도한다.
 */
export async function resolveLegalDongsAsync(
  sigunguCd: string,
  options: {
    apiKey?: string | null;
    /** 테스트 주입용 fetch (기본 fetchText) */
    fetcher?: (url: string) => Promise<string>;
    /** 시군구 이름 검색어로 쓸 값 (예: "충청북도 증평군"). 없으면 코드만으로 조회하지 않는다. */
    searchName?: string;
    /** 시도 이름 — 세종처럼 시군구 이름이 시도와 겹칠 때 마지막 시도로 다시 시도한다. */
    sido?: string;
    /** 캐시 무시 */
    noCache?: boolean;
  } = {},
): Promise<LegalDongResolution> {
  const key = normalizeSigungu(sigunguCd);

  const listed = LEGAL_DONGS[key];
  if (listed && listed.length > 0) {
    return { dongs: listed, estimated: false, source: "static" };
  }

  const now = Date.now();
  if (!options.noCache) {
    const cached = cache.get(key);
    if (cached && cached.expiresAt > now) return cached.resolution;
  }

  const fallback = (note?: string): LegalDongResolution => ({
    ...resolveLegalDongs(key),
    source: "estimated",
    note,
  });

  const apiKey = (options.apiKey ?? "").trim();
  if (!apiKey) {
    const resolution = fallback("법정동 코드 목록이 없고 DATA_GO_KR_API_KEY도 없어 표준 코드 슬롯으로 추정 조회");
    cache.set(key, { resolution, expiresAt: now + FAILURE_TTL_MS });
    return resolution;
  }

  // "충청북도 증평군"으로 먼저, 원천 표기가 달라 결과가 없으면 "증평군"으로 한 번 더 시도한다.
  const searchName = (options.searchName ?? "").trim();
  const names = Array.from(
    new Set(
      [searchName, searchName.split(/\s+/).pop() ?? "", options.sido ?? ""]
        .map((name) => name.trim())
        .filter(Boolean),
    ),
  );

  if (names.length === 0) {
    const resolution = fallback("시군구 이름을 알 수 없어 법정동 동적 조회를 건너뜀");
    cache.set(key, { resolution, expiresAt: now + FAILURE_TTL_MS });
    return resolution;
  }

  const fetcher =
    options.fetcher ??
    ((url: string) =>
      fetchText(url, { headers: { Accept: "application/json" } }, { timeoutMs: 8000, retries: 1, baseDelayMs: 300 }));
  const rows = await fetchStanReginCd(key, apiKey, names, fetcher);
  const dongs = rows ? rowsToLegalDongs(rows, key) : [];

  if (dongs.length === 0) {
    const resolution = fallback("법정동 조회 결과가 없어 표준 코드 슬롯으로 추정 조회 (결과가 일부만 잡힐 수 있음)");
    cache.set(key, { resolution, expiresAt: now + FAILURE_TTL_MS });
    return resolution;
  }

  const resolution: LegalDongResolution = {
    dongs,
    estimated: false,
    source: "publicdata",
    note: `법정동 ${dongs.length}곳을 공공데이터포털에서 동적 조회`,
  };
  cache.set(key, { resolution, expiresAt: now + SUCCESS_TTL_MS });
  return resolution;
}
