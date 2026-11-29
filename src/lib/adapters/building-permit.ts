import type { BuildingRecord, DataStatus } from "../types";
import { compactDate } from "../date-range";
import { fetchText } from "../http";
import { parseXmlItems, parseXmlValue } from "../xml";
import { parseKoreanAddress, normalizeJibun } from "../address";
import { buildPnu, normalizePnu, parseJibun } from "../pnu";
import type {
  BuildingCollectResult,
  BuildingSource,
  CollectContext,
  RegisterDetail,
} from "./types";

const BASE_URL = "https://apis.data.go.kr/1613000/ArchPmsHubService/getApBasisOulnInfo";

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

/** 건축HUB 건축인허가정보 응답 1건 → 정규화 레코드 */
export function mapPermitRecord(raw: Record<string, string>): BuildingRecord | null {
  const sigunguCd = pick(raw, ["sigunguCd", "sigunguCdNm"]);
  const bjdongCd = pick(raw, ["bjdongCd"]);
  const platPlc = pick(raw, ["platPlc", "newPlatPlc", "platPlcNm"]) ?? "";
  const parsed = parseKoreanAddress(platPlc);

  const jibun =
    normalizeJibun(pick(raw, ["jibun", "ji"])) ??
    normalizeJibun(
      [pick(raw, ["bun"]), pick(raw, ["ji"])]
        .filter((v) => v !== null)
        .map((v) => String(Number(v)))
        .join("-"),
    ) ??
    parsed.jibun;

  if (!jibun) return null;
  const { bonbeon, bubeon, mountain } = parseJibun(jibun);

  const legalDongCode =
    sigunguCd && bjdongCd && sigunguCd.length === 5 && bjdongCd.length === 5
      ? `${sigunguCd}${bjdongCd}`
      : null;

  const pnu = legalDongCode
    ? buildPnu({ legalDongCode, mountain, bonbeon, bubeon })
    : normalizePnu(pick(raw, ["pnu"]));

  const permitDate = toISODate(pick(raw, ["pmsDay", "pmsDe", "archPmsDay", "pmsDayNm"])) ??
    toISODate(pick(raw, ["useAprDay"])) ??
    "";

  const mainUseName = pick(raw, ["mainPurpsCdNm", "mainPurpsNm", "mainPurpsCd"]) ?? "";
  const detailUseName = pick(raw, ["etcPurps", "detailPurpsNm", "etcPurpsNm"]);

  return {
    sourceId: pick(raw, ["mgmPmsrgstPk", "mgmNo", "archPmsNo"]) ?? pnu ?? `${platPlc}-${jibun}`,
    pnu,
    legalDongCode: legalDongCode ?? "",
    sigunguCode: sigunguCd?.slice(0, 5) ?? "",
    legalDongName: parsed.legalDongName ?? "",
    jibun,
    address: platPlc,
    buildingName: pick(raw, ["bldNm", "dongNm"]) ?? "",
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

/**
 * 건축HUB 건축인허가정보(허가·신고) 수집기.
 * 시군구 단위로 기간 내 인허가 건을 페이지네이션으로 가져온다.
 * API 키가 없으면 live=false 상태로 생성되고, 파이프라인은 목업 소스로 대체한다.
 */
export class DataGoKrBuildingSource implements BuildingSource {
  readonly name = "건축HUB 건축인허가정보";
  readonly live = true;

  constructor(
    private readonly apiKey: string,
    private readonly options: { maxPages?: number; numOfRows?: number } = {},
  ) {}

  async fetchPermits(context: CollectContext): Promise<BuildingCollectResult> {
    const records: BuildingRecord[] = [];
    const messages: string[] = [];
    let calls = 0;
    let failures = 0;
    const maxPages = this.options.maxPages ?? 5;
    const numOfRows = this.options.numOfRows ?? 100;

    for (const region of context.regions) {
      for (let page = 1; page <= maxPages; page += 1) {
        const params = new URLSearchParams({
          serviceKey: this.apiKey,
          sigunguCd: region.sigunguCd,
          bjdongCd: "00000",
          platGbCd: "0",
          startDate: compactDate(context.range.from),
          endDate: compactDate(context.range.to),
          numOfRows: String(numOfRows),
          pageNo: String(page),
        });

        try {
          const text = await fetchText(`${BASE_URL}?${params.toString()}`, {
            headers: { Accept: "application/json, application/xml;q=0.9" },
          }, { timeoutMs: 12000, retries: 2 });
          calls += 1;

          const items = parseXmlItems(text);
          const resultCode = parseXmlValue(text, "resultCode");
          if (resultCode && resultCode !== "00" && resultCode !== "000") {
            failures += 1;
            messages.push(`${region.name}: resultCode ${resultCode} ${parseXmlValue(text, "resultMsg") ?? ""}`);
            break;
          }

          for (const item of items) {
            const mapped = mapPermitRecord(item);
            if (mapped) {
              mapped.sourceStatus = "verified";
              records.push(mapped);
            }
          }

          const total = Number(parseXmlValue(text, "totalCount") ?? "0");
          if (items.length === 0 || records.length >= total || total === 0) break;
        } catch (error) {
          failures += 1;
          messages.push(`${region.name}: ${error instanceof Error ? error.message : "호출 실패"}`);
          break;
        }
      }
    }

    const status: DataStatus = failures === 0 ? "verified" : records.length > 0 ? "verified" : "api_error";
    return {
      records,
      status,
      message:
        messages.length > 0
          ? `일부 조회 실패 ${failures}건 — ${messages.slice(0, 3).join(" / ")}`
          : `${records.length}건 수집 (${calls}회 호출)`,
      calls,
    };
  }

  async fetchRegisterDetail(
    record: BuildingRecord,
    _context: CollectContext,
  ): Promise<RegisterDetail> {
    const legalDongCode = record.legalDongCode?.replace(/[^0-9]/g, "");
    if (!legalDongCode || legalDongCode.length !== 10) {
      return { platAreaM2: null, totalFloorAreaM2: null, buildingAreaM2: null, mainUseName: null, detailUseName: null, status: "manual_needed", message: "법정동코드 없음" };
    }
    const parsed = parseJibun(record.jibun);
    const params = new URLSearchParams({
      serviceKey: this.apiKey,
      sigunguCd: legalDongCode.slice(0, 5),
      bjdongCd: legalDongCode.slice(5, 10),
      platGbCd: parsed.mountain ? "1" : "0",
      bun: String(parsed.bonbeon).padStart(4, "0"),
      ji: String(parsed.bubeon).padStart(4, "0"),
      numOfRows: "10",
      pageNo: "1",
    });

    try {
      const text = await fetchText(
        `https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo?${params.toString()}`,
        { headers: { Accept: "application/json, application/xml;q=0.9" } },
        { timeoutMs: 12000, retries: 1 },
      );
      const items = parseXmlItems(text);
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
