import type { BuildingRecord, DataStatus } from "../types";
import { compactDate } from "../date-range";
import { fetchText, RateLimiter } from "../http";
import { parseDataGoKrItems } from "../publicdata";
import { parseKoreanAddress, normalizeJibun } from "../address";
import { buildPnu, normalizePnu, parseJibun } from "../pnu";
import { legalDongCode as makeLegalDongCode } from "../config/bjdong";
import { resolveLegalDongsAsync } from "../config/bjdong-dynamic";
import { mapWithConcurrency } from "../async";
import type {
  BuildingCollectResult,
  BuildingSource,
  CollectContext,
  RegisterDetail,
} from "./types";

const BASE_URL = "https://apis.data.go.kr/1613000/ArchPmsHubService/getApBasisOulnInfo";
const REGISTER_URL = "https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo";

/** 한 번 실행에서 동시에 열 수 있는 공공데이터 호출 수 (서버리스 시간 예산 보호) */
const DEFAULT_CONCURRENCY = 6;
/**
 * 공공데이터포털은 초당 요청 제한을 둔다(초과 시 HTTP 429 LIMITED_NUMBER_OF_SERVICE_REQUESTS_PER_SECOND).
 * 개발계정에서 동시 8개로 물리치면 429가 나므로 호출 간격을 70ms(초당 약 14건)로 벌린다.
 */
const REQUEST_INTERVAL_MS = 110;

function pick(record: Record<string, string>, names: string[]): string | null {
  for (const name of names) {
    const value = record[name];
    if (value !== undefined && value !== null && String(value).trim() !== "") return String(value).trim();
  }
  return null;
}

function toNumber(value: string | null): number {
  if (!value) return 0;
  const n = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function toISODate(value: string | null): string | null {
  if (!value) return null;
  const digits = value.replace(/[^0-9]/g, "");
  if (digits.length !== 8) return null;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

function toPermitType(value: string | null): BuildingRecord["permitType"] {
  if (!value) return "기타";
  if (value.includes("신고")) return "신고";
  if (value.includes("허가")) return "허가";
  return "기타";
}

/**
 * 건축HUB의 bldNm에는 상호 대신 "덕산을 산수리 66-1 제2종근린생활시설" 같은
 * 주소·용도 문자열이 들어오는 경우가 많다. 지도 검색어로 쓸 수 없는 값은 비운다.
 */
function cleanBuildingName(raw: string | null): string {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!name) return "";
  if (/근린생활시설|근생/.test(name)) return "";
  if (/(리|동|읍|면)\s*\d+(-\d+)?/.test(name)) return "";
  if (/번지$/.test(name)) return "";
  return name;
}

/** 제한된 동시성으로 비동기 작업을 순회한다. */
/**
 * 건축HUB 건축인허가정보 응답 1건 → 정규화 레코드
 * (bun/ji가 오면 지번 문자열보다 우선한다 — 산 지번 표기 오차를 줄인다)
 */
export function mapPermitRecord(raw: Record<string, string>): BuildingRecord | null {
  const sigunguCd = pick(raw, ["sigunguCd"]);
  const bjdongCd = pick(raw, ["bjdongCd"]);
  const platPlc = pick(raw, ["platPlc", "newPlatPlc", "platPlcNm"]) ?? "";
  const parsed = parseKoreanAddress(platPlc);
  const isMountain = pick(raw, ["platGbCd"]) === "1";

  const bun = toNumber(pick(raw, ["bun"]));
  const ji = toNumber(pick(raw, ["ji"]));

  const jibun =
    bun > 0
      ? `${isMountain ? "산" : ""}${bun}${ji > 0 ? `-${ji}` : ""}`
      : normalizeJibun(pick(raw, ["jibun"])) ?? parsed.jibun;

  if (!jibun) return null;

  const parsedJibun = parseJibun(jibun);
  const legalDongCode = sigunguCd && bjdongCd ? makeLegalDongCode(sigunguCd, bjdongCd) : null;

  const pnu = legalDongCode
    ? buildPnu({
        legalDongCode,
        mountain: parsedJibun.mountain || isMountain,
        bonbeon: parsedJibun.bonbeon,
        bubeon: parsedJibun.bubeon,
      })
    : normalizePnu(pick(raw, ["pnu"]));

  const permitDate =
    toISODate(pick(raw, ["pmsDay", "pmsDe", "archPmsDay", "pmsDayNm"])) ??
    toISODate(pick(raw, ["useAprDay"])) ??
    "";

  const mainUseName = pick(raw, ["mainPurpsCdNm", "mainPurpsNm", "mainPurpsCd"]) ?? "";
  const detailUseName = pick(raw, ["etcPurps", "detailPurpsNm", "etcPurpsNm"]);

  return {
    sourceId:
      pick(raw, ["mgmPmsrgstPk", "mgmNo", "archPmsNo"]) ?? pnu ?? `${platPlc}-${jibun}`,
    pnu,
    legalDongCode: legalDongCode ?? "",
    sigunguCode: sigunguCd?.slice(0, 5) ?? "",
    legalDongName: parsed.legalDongName ?? "",
    jibun,
    address: platPlc,
    buildingName: cleanBuildingName(pick(raw, ["bldNm", "dongNm"])),
    mainUseName,
    detailUseName,
    permitType: toPermitType(pick(raw, ["pmsGbCdNm", "pmsGbNm", "pmsGbCd"])),
    permitDate,
    platAreaM2: toNumber(pick(raw, ["platArea", "platAreaM2"])),
    totalFloorAreaM2: toNumber(pick(raw, ["totArea", "totAreaM2"])),
    buildingAreaM2: toNumber(pick(raw, ["archArea", "archAreaM2"])),
    floorCount: toNumber(pick(raw, ["grndFlrCnt", "flrCnt"])),
    sourceStatus: "verified",
    lat: null,
    lng: null,
  };
}

interface DongFetchResult {
  dong: string;
  dongName: string;
  records: BuildingRecord[];
  calls: number;
  error: string | null;
  totalCount: number;
  complete: boolean;
  /** 결과가 0건일 때 원천 응답 앞부분 (연동 진단용) */
  sample: string | null;
}

/**
 * 건축HUB 건축인허가정보(허가·신고) 수집기.
 *
 * 시군구 아래 **읍·면·동(bjdongCd)별로** 기간 내 인허가 건을 조회한다.
 * (`bjdongCd="00000"`은 0건이므로 반드시 실제 법정동코드가 필요하다 — config/bjdong 참고)
 * 읍·면·동 조회는 동시 6개로 묶어 병렬 처리하고, 전체 시간 예산(기본 18초)을 넘으면
 * 남은 동은 건너뛰고 경고를 남긴다. Vercel Hobby(함수 60초)에서 504가 나지 않게 하기 위함이다.
 * API 키가 없으면 live=false 상태로 생성되고, 파이프라인은 목업 소스로 대체한다.
 */
export class DataGoKrBuildingSource implements BuildingSource {
  readonly name = "건축HUB 건축인허가정보";
  readonly live = true;
  private readonly limiter = new RateLimiter(REQUEST_INTERVAL_MS);

  constructor(
    private readonly apiKey: string,
    private readonly options: {
      maxPages?: number;
      numOfRows?: number;
      concurrency?: number;
      /** 읍·면·동 순회 전체 시간 예산(ms) */
      timeBudgetMs?: number;
    } = {},
  ) {}

  private async fetchDong(
    sigunguCd: string,
    bjdongCd: string,
    dongName: string,
    context: CollectContext,
    maxPages: number,
    numOfRows: number,
  ): Promise<DongFetchResult> {
    const records: BuildingRecord[] = [];
    let calls = 0;
    let totalCount = 0;
    let error: string | null = null;
    let complete = false;
    let sample: string | null = null;

    for (let page = 1; page <= maxPages; page += 1) {
      const params = new URLSearchParams({
        serviceKey: this.apiKey,
        sigunguCd,
        bjdongCd,
        startDate: compactDate(context.range.from),
        endDate: compactDate(context.range.to),
        numOfRows: String(numOfRows),
        pageNo: String(page),
        _type: "json",
      });

      try {
        await this.limiter.wait();
        const text = await fetchText(
          `${BASE_URL}?${params.toString()}`,
          { headers: { Accept: "application/json" } },
          { timeoutMs: 9000, retries: 2, baseDelayMs: 350 },
        );
        calls += 1;

        const parsed = parseDataGoKrItems(text);
        const resultCode = parsed.resultCode;
        if (resultCode && resultCode !== "00" && resultCode !== "000") {
          error = `${dongName}: resultCode ${resultCode} ${parsed.resultMsg ?? ""}`.trim();
          break;
        }

        const items = parsed.items;
        totalCount = parsed.totalCount || totalCount;

        if (items.length === 0 && page === 1) {
          sample = text.replace(/\s+/g, " ").slice(0, 400);
        }

        for (const item of items) {
          const mapped = mapPermitRecord(item);
          if (mapped) records.push(mapped);
        }

        // 마지막 페이지이거나, 응답이 한 페이지를 채우지 못했거나, 전체 건수를 다 받았으면 종료
        if (items.length < numOfRows || page >= maxPages || (totalCount > 0 && records.length >= totalCount)) {
          complete = totalCount === 0 || records.length >= totalCount || items.length < numOfRows;
          break;
        }
      } catch (caught) {
        error = `${dongName}: ${caught instanceof Error ? caught.message : "호출 실패"}`;
        break;
      }
    }

    return { dong: bjdongCd, dongName, records, calls, error, totalCount, complete, sample };
  }

  async fetchPermits(context: CollectContext): Promise<BuildingCollectResult> {
    // 읍·면 지역은 인허가 건이 리 단위 법정동코드로 적재되어 있어, 진천군 90곳·음성군 124곳의
    // 읍·면·리 코드를 각각 조회한다. 한 곳당 1페이지(100건)가 기본이고,
    // 한 페이지를 꽉 채운 경우에만(데이터가 더 있을 수 있음) 두 번째 페이지를 이어 붙인다.
    const maxPages = this.options.maxPages ?? 2;
    const numOfRows = this.options.numOfRows ?? 100;
    const concurrency = this.options.concurrency ?? DEFAULT_CONCURRENCY;
    const deadline = Date.now() + (this.options.timeBudgetMs ?? 28000);

    const messages: string[] = [];
    const details: string[] = [];
    const collected: BuildingRecord[] = [];
    const retryQueue: { sigunguCd: string; code: string; name: string }[] = [];
    let calls = 0;
    let failures = 0;
    let skippedDongs = 0;

    for (const region of context.regions) {
      // 진천·음성은 정적 목록, 그 외 시군구는 공공데이터포털 법정동코드 조회로 채운다.
      // 시군구 실행 이력에 저장된 법정동 목록이 있으면 StanReginCd 를 다시 부르지 않는다.
      const cachedDongs = context.dongCache?.[region.sigunguCd];
      const { dongs, estimated, source, note } =
        cachedDongs && cachedDongs.dongs.length > 0
          ? {
              dongs: cachedDongs.dongs,
              estimated: false,
              source: (cachedDongs.source || "publicdata") as "static" | "publicdata" | "estimated",
              note: cachedDongs.note ?? "저장된 법정동 목록 사용 (StanReginCd 재호출 없음)",
            }
          : await resolveLegalDongsAsync(region.sigunguCd, {
              apiKey: this.apiKey,
              searchName: [region.sido, region.name].filter(Boolean).join(" "),
              sido: region.sido,
            });
      if (!cachedDongs && !estimated && context.dongCache) {
        context.dongCache[region.sigunguCd] = { dongs, source, note };
      }
      if (estimated) {
        messages.push(`${region.name}: ${note ?? "읍·면·동 코드 목록이 없어 표준 코드 슬롯으로 조회"}`);
      } else if (source === "publicdata") {
        details.push(`${region.name}: ${note ?? `법정동 ${dongs.length}곳 동적 조회`}`);
      }

      const results = await mapWithConcurrency(dongs, concurrency, async (dong) => {
        if (Date.now() > deadline) return null;
        return this.fetchDong(region.sigunguCd, dong.code, dong.name, context, maxPages, numOfRows);
      });

      const perDong: number[] = [];
      const perParent = new Map<string, number>();
      let regionCollected = 0;
      let zeroSample: string | null = null;
      for (const result of results) {
        if (!result) {
          skippedDongs += 1;
          continue;
        }
        calls += result.calls;
        if (result.error) {
          failures += 1;
          messages.push(result.error);
          retryQueue.push({ sigunguCd: region.sigunguCd, code: result.dong, name: result.dongName });
        }
        const count = result.records.length;
        regionCollected += count;
        if (count > 0) {
          perDong.push(count);
          const parent = dongs.find((d) => d.code === result.dong)?.parent;
          if (parent) perParent.set(parent, (perParent.get(parent) ?? 0) + count);
        }
        if (!zeroSample && result.sample && count === 0) {
          zeroSample = `${result.dongName}(${result.dong}) ${result.sample}`;
        }
        collected.push(...result.records);
      }

      const parentSummary = [...perParent.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([name, count]) => `${name} ${count}`)
        .join(", ");

      details.push(
        `${region.name} 읍·면·리 ${dongs.length}곳 조회${
          estimated ? " (코드 추정)" : source === "publicdata" ? " (법정동 동적 조회)" : ""
        } — ${
          regionCollected > 0            ? `${dongs.filter((d) => !d.parent).length}개 읍·면 / 리 ${perDong.length}곳에서 수집`
            : "수집 0건"
        }${parentSummary ? ` (${parentSummary})` : ""}`,
      );
      if (perDong.length === 0 && zeroSample) {
        details.push(`원천 응답 예: ${zeroSample.slice(0, 300)}`);
      }
    }

    // 초당 요청 제한(429)으로 빠진 읍·면·리가 있으면 시간 예산 안에서 한 번 더 시도한다.
    let retried = 0;
    if (retryQueue.length > 0 && deadline - Date.now() > 4000) {
      const retriedResults = await mapWithConcurrency(retryQueue, 2, async (target) => {
        if (Date.now() > deadline) return null;
        retried += 1;
        return this.fetchDong(target.sigunguCd, target.code, target.name, context, maxPages, numOfRows);
      });
      retryQueue.length = 0;
      for (const result of retriedResults) {
        if (!result) continue;
        calls += result.calls;
        if (result.error) {
          messages.push(result.error);
          continue;
        }
        failures = Math.max(0, failures - 1);
        collected.push(...result.records);
      }
      details.push(`초당 요청 제한으로 빠진 ${retried}곳을 한 번 더 조회`);
    }

    // 같은 관리번호(또는 PNU)는 한 번만 남긴다 — 페이지 경계 중복 방지
    const unique: BuildingRecord[] = [];
    const seen = new Set<string>();
    for (const record of collected) {
      const key = `${
        record.sourceId || "_"
      }|${record.pnu ?? record.legalDongCode + record.jibun}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(record);
    }

    if (skippedDongs > 0) {
      messages.push(`시간 예산 초과로 읍·면·동 ${skippedDongs}곳 조회 건너뜀`);
    }

    const status: DataStatus = failures === 0 ? "verified" : unique.length > 0 ? "verified" : "api_error";
    return {
      records: unique,
      status,
      message:
        messages.length > 0
          ? `일부 조회 실패 ${failures}건 — ${messages.slice(0, 3).join(" / ")}`
          : `${unique.length}건 수집 (${calls}회 호출)`,
      calls,
      details,
    };
  }

  async fetchRegisterDetail(
    record: BuildingRecord,
    _context: CollectContext,
  ): Promise<RegisterDetail> {
    const legalDong = record.legalDongCode?.replace(/[^0-9]/g, "");
    if (!legalDong || legalDong.length !== 10) {
      return { platAreaM2: null, totalFloorAreaM2: null, buildingAreaM2: null, mainUseName: null, detailUseName: null, status: "manual_needed", message: "법정동코드 없음" };
    }
    const parsed = parseJibun(record.jibun);
    const params = new URLSearchParams({
      serviceKey: this.apiKey,
      sigunguCd: legalDong.slice(0, 5),
      bjdongCd: legalDong.slice(5, 10),
      platGbCd: parsed.mountain ? "1" : "0",
      bun: String(parsed.bonbeon).padStart(4, "0"),
      ji: String(parsed.bubeon).padStart(4, "0"),
      numOfRows: "10",
      pageNo: "1",
      _type: "json",
    });

    try {
      await this.limiter.wait();
      const text = await fetchText(
        `${REGISTER_URL}?${params.toString()}`,
        { headers: { Accept: "application/json" } },
        { timeoutMs: 8000, retries: 2, baseDelayMs: 350 },
      );
      const items = parseDataGoKrItems(text).items;
      if (items.length === 0) {
        return { platAreaM2: null, totalFloorAreaM2: null, buildingAreaM2: null, mainUseName: null, detailUseName: null, status: "manual_needed", message: "건축물대장 조회 결과 없음" };
      }
      const item = items[0];
      const platArea = toNumber(pick(item, ["platArea"]));
      const totArea = toNumber(pick(item, ["totArea"]));
      const archArea = toNumber(pick(item, ["archArea"]));
      return {
        platAreaM2: platArea > 0 ? platArea : null,
        totalFloorAreaM2: totArea > 0 ? totArea : null,
        buildingAreaM2: archArea > 0 ? archArea : null,
        mainUseName: pick(item, ["mainPurpsCdNm"]),
        detailUseName: pick(item, ["etcPurps"]),
        status: "verified",
        message: null,
      };
    } catch (error) {
      return {
        platAreaM2: null,
        totalFloorAreaM2: null,
        buildingAreaM2: null,
        mainUseName: null,
        detailUseName: null,
        status: "api_error",
        message: error instanceof Error ? error.message : "건축물대장 호출 실패",
      };
    }
  }
}
