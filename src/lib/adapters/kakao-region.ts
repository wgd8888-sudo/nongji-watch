/**
 * 접속자 위·경도 → 현재 시군구 판별 (카카오 로컬 `coord2regioncode`).
 *
 * 카카오 REST API 키는 이미 지도 POI 검증에 쓰고 있고(일 10만~30만 건 무료), 좌표 1건당 호출 1회다.
 * 응답의 `region_type`이 `B`(법정동)인 문서를 우선 사용하고, 법정동 문서가 없으면 `H`(행정동)로 대체한다.
 * 법정동 코드 10자리의 앞 5자리가 곧 시군구 코드(건축HUB `sigunguCd`)다.
 */
import { fetchText } from "../http";
import { findSigunguCenter } from "../config/sigungu-coords";

const KAKAO_REGION_URL = "https://dapi.kakao.com/v2/local/geo/coord2regioncode.json";

export interface ResolvedRegion {
  /** 시군구코드 5자리 */
  code: string;
  /** 표시 이름 (예: 음성군). 전국 시군구 표에 없으면 카카오 지역명 */
  name: string;
  /** 시도 이름 */
  sido: string;
  /** 카카오가 준 법정동/행정동 이름 (법정동이면 리·동까지) */
  dongName: string;
  /** B: 법정동, H: 행정동 */
  regionType: "B" | "H";
  /** 법정동코드 원본 10자리 */
  regionCode: string;
}

interface KakaoRegionDocument {
  region_type?: string;
  code?: string;
  address_name?: string;
  region_1depth_name?: string;
  region_2depth_name?: string;
  region_3depth_name?: string;
  region_4depth_name?: string;
}

/** coord2regioncode 응답 본문을 현재 시군구로 해석한다. */
export function parseCoord2RegionCode(text: string): ResolvedRegion | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  const documents = (parsed as { documents?: unknown })?.documents;
  if (!Array.isArray(documents) || documents.length === 0) return null;

  const list = documents.filter(
    (doc): doc is KakaoRegionDocument => Boolean(doc && typeof doc === "object"),
  );
  const legal = list.find((doc) => doc.region_type === "B" && typeof doc.code === "string");
  const chosen = legal ?? list.find((doc) => typeof doc.code === "string");
  if (!chosen?.code) return null;

  const regionCode = String(chosen.code).replace(/[^0-9]/g, "");
  if (regionCode.length < 5) return null;
  const code = regionCode.slice(0, 5);

  const center = findSigunguCenter(code);
  const kakaoSigungu = String(chosen.region_2depth_name ?? "").trim();
  const kakaoSido = String(chosen.region_1depth_name ?? "").trim();

  return {
    code,
    name: center?.name ?? (kakaoSigungu || code),
    sido: center?.sido ?? kakaoSido,
    dongName: String(chosen.region_3depth_name ?? "").trim(),
    regionType: chosen.region_type === "H" ? "H" : "B",
    regionCode,
  };
}

export interface RegionLookupResult {
  ok: boolean;
  region?: ResolvedRegion;
  /** 실패 사유 (no_key / http_xxx / no_result / bad_coords) */
  reason?: string;
  message?: string;
}

/**
 * 좌표로 현재 시군구를 판별한다. 키가 없거나 호출이 실패하면 ok=false 로 돌려주고,
 * 호출부는 기존 기본 지역(진천·음성)으로 동작을 이어간다.
 */
export async function resolveRegionFromCoords(
  lat: number,
  lng: number,
  restApiKey: string | undefined | null,
): Promise<RegionLookupResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { ok: false, reason: "bad_coords", message: "위·경도 값이 올바르지 않습니다." };
  }
  const key = (restApiKey ?? "").trim();
  if (!key) {
    return { ok: false, reason: "no_key", message: "카카오 REST API 키가 설정되어 있지 않습니다." };
  }

  const params = new URLSearchParams({
    x: String(lng),
    y: String(lat),
    input_coord: "WGS84",
  });

  try {
    const text = await fetchText(
      `${KAKAO_REGION_URL}?${params.toString()}`,
      {
        headers: {
          Accept: "application/json",
          Authorization: `KakaoAK ${key}`,
        },
      },
      { timeoutMs: 6000, retries: 1, baseDelayMs: 250 },
    );
    const region = parseCoord2RegionCode(text);
    if (!region) {
      return { ok: false, reason: "no_result", message: "해당 좌표의 행정구역을 찾지 못했습니다." };
    }
    return { ok: true, region };
  } catch (error) {
    const message = error instanceof Error ? error.message : "카카오 지역 조회 실패";
    const status = /HTTP (\d{3})/.exec(message)?.[1];
    return {
      ok: false,
      reason: status ? `http_${status}` : "request_failed",
      message,
    };
  }
}
