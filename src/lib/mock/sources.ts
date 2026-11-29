/**
 * 목업 어댑터: 외부 키가 없거나 호출이 불가능할 때 파이프라인이 멈추지 않도록 하는 대체 구현.
 * 결과의 status 는 항상 "mock" 으로 표시되어 실데이터와 구분된다.
 */
import type {
  BuildingCollectResult,
  BuildingSource,
  CollectContext,
  NearbyQuery,
  ParcelSearchResult,
  ParcelSource,
  PoiQuery,
  PoiVerifier,
  RegisterDetail,
} from "../adapters/types";
import type { BuildingRecord, FarmlandParcel, PoiSummary } from "../types";
import { buildMockPermits, MOCK_DISCLAIMER } from "./permits";
import { seededRandom, hashString } from "./random";
import { isWithinRange } from "../date-range";
import { buildPnu, parseJibun, parsePnu } from "../pnu";
import { roundMeters } from "../geo";

export class MockBuildingSource implements BuildingSource {
  readonly name = "목업 건축인허가";
  readonly live = false;

  async fetchPermits(context: CollectContext): Promise<BuildingCollectResult> {
    const all = buildMockPermits(context.range.to);
    const records = all.filter((r) => r.permitDate && isWithinRange(r.permitDate, context.range));
    return {
      records,
      status: "mock",
      message: `${records.length}건 (목업) — ${MOCK_DISCLAIMER}`,
      calls: 0,
    };
  }

  async fetchRegisterDetail(_record: BuildingRecord, _context: CollectContext): Promise<RegisterDetail> {
    return {
      platAreaM2: null,
      totalFloorAreaM2: null,
      buildingAreaM2: null,
      mainUseName: null,
      detailUseName: null,
      status: "mock",
      message: "목업 모드에서는 건축물대장을 조회하지 않습니다",
    };
  }
}

const JIMOK_POOL = ["전", "답", "과"] as const;

/** 목업 인접 필지 생성 (결정적) */
export function mockParcelsFor(query: NearbyQuery): FarmlandParcel[] {
  const key = query.pnu ?? query.address ?? "unknown";
  const rnd = seededRandom(key);
  const bucket = hashString(key) % 100;
  const count = bucket < 20 ? 0 : bucket < 45 ? 2 : bucket < 70 ? 3 : bucket < 90 ? 4 : 5;

  const parsed = parsePnu(query.pnu);
  const sourceJibun = parseJibun(query.jibun);
  const legalDongCode = (parsed?.legalDongCode ?? query.legalDongCode ?? "").slice(0, 10);

  const parcels: FarmlandParcel[] = [];
  for (let i = 0; i < count; i += 1) {
    const roll = rnd();
    const jimok: "전" | "답" | "과" = roll < 0.45 ? "전" : roll < 0.85 ? "답" : "과";
    const distance = roundMeters(6 + i * 4.2 + rnd() * 3.5);
    if (distance > query.radiusM) continue;

    const bonbeon = Math.max(1, (sourceJibun.bonbeon || 100) + i + 1);
    const bubeon = rnd() < 0.3 ? Math.floor(rnd() * 5) : 0;
    const pnu = legalDongCode.length === 10
      ? buildPnu({ legalDongCode, mountain: false, bonbeon, bubeon })
      : `${legalDongCode}${String(i).padStart(9, "0")}`.slice(0, 19);

    parcels.push({
      pnu,
      legalDongCode,
      legalDongName: query.legalDongName || "",
      jibun: bubeon > 0 ? `${bonbeon}-${bubeon}` : `${bonbeon}`,
      jimok,
      areaM2: Math.round((320 + rnd() * 2600) * 10) / 10,
      distanceM: distance,
      lat: query.lat !== null ? query.lat + (rnd() - 0.5) * 0.0004 : null,
      lng: query.lng !== null ? query.lng + (rnd() - 0.5) * 0.0004 : null,
      sourceStatus: "mock",
    });
  }

  return parcels;
}

export class MockParcelSource implements ParcelSource {
  readonly name = "목업 연속지적도";
  readonly live = false;

  async geocode(address: string): Promise<{ lat: number; lng: number } | null> {
    const rnd = seededRandom(address);
    return { lat: 36.88 + rnd() * 0.1, lng: 127.5 + rnd() * 0.2 };
  }

  async findNearby(query: NearbyQuery): Promise<ParcelSearchResult> {
    return {
      parcels: mockParcelsFor(query),
      status: "mock",
      message: "목업 연속지적도 — 실제 필지 정보가 아닙니다",
    };
  }
}

export class MockPoiVerifier implements PoiVerifier {
  readonly name = "목업 지도 검증";
  readonly live = false;

  async verify(query: PoiQuery): Promise<PoiSummary> {
    const key = query.pnu ?? query.address ?? query.buildingName;
    const bucket = hashString(`poi:${key}`) % 100;
    const matchedCount = bucket < 50 ? 2 : bucket < 75 ? 1 : bucket < 90 ? 3 : 0;
    const checkedAt = new Date().toISOString();

    return {
      status: "mock",
      matchedCount,
      respondedCount: 0,
      primaryName: matchedCount > 0 ? query.buildingName : null,
      primaryCategory: matchedCount > 0 ? "목업 업종" : null,
      checkedAt,
      providers: [
        {
          provider: "mock",
          status: "mock",
          matchedName: matchedCount > 0 ? query.buildingName : null,
          category: matchedCount > 0 ? "목업 업종" : null,
          address: matchedCount > 0 ? query.address : null,
          distanceM: matchedCount > 0 ? 12.4 : null,
          nameSimilarity: matchedCount > 0 ? 1 : null,
          message: "목업 응답 (실제 지도 조회 아님)",
          checkedAt,
        },
      ],
    };
  }
}
