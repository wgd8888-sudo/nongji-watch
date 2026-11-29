import type { Region } from "../types";
import { findSigunguCenter } from "./sigungu-coords";

/**
 * 대상 시군구 설정.
 * 법정동코드 앞 5자리(시군구코드)를 키로 하며, 여기에 추가하면 UI/파이프라인에 바로 반영된다.
 *
 * ※ 시군구코드는 행정안전부 법정동코드의 앞 5자리다. (자주 헷갈리는 충북 코드 정리)
 *   43111~43114 청주시 상당·서원·흥덕·청원구 / 43130 충주시 / 43150 제천시
 *   43720 보은군 / 43730 옥천군 / 43740 영동군 / 43745 증평군
 *   43750 진천군 / 43760 괴산군 / 43770 음성군 / 43800 단양군
 *
 * 여기 없는 시군구도 `ensureRegion()`이 전국 시군구 표(`sigungu-coords.ts`)에서 이름·좌표를 찾아
 * 그대로 실행 대상으로 만들 수 있다. (위치 기반 인근 시군구 실행용)
 */
export const REGIONS: Region[] = [
  {
    code: "43750",
    name: "진천군",
    sido: "충청북도",
    sigunguCd: "43750",
    center: { lat: 36.8554, lng: 127.4357 },
    active: true,
  },
  {
    code: "43770",
    name: "음성군",
    sido: "충청북도",
    sigunguCd: "43770",
    center: { lat: 36.9403, lng: 127.6905 },
    active: true,
  },
];

/** 위치 권한을 쓰지 않을 때의 기본 실행 지역 */
export const DEFAULT_REGION_CODES = REGIONS.filter((r) => r.active).map((r) => r.code);

export function getActiveRegions(): Region[] {
  return REGIONS.filter((r) => r.active);
}

export function findRegion(code: string): Region | undefined {
  return REGIONS.find((r) => r.code === code || r.sigunguCd === code);
}

/**
 * 코드 하나를 실행 가능한 Region으로 만든다.
 * 설정 목록에 있으면 그대로, 없으면 전국 시군구 표에서 이름·시도·중심 좌표를 채운다.
 * 표에도 없는 코드는 코드 문자열을 이름으로 쓴다(건축HUB 조회는 코드만으로 가능).
 */
export function ensureRegion(code: string): Region {
  const key = String(code ?? "").replace(/[^0-9]/g, "").slice(0, 5);
  const known = findRegion(key);
  if (known) return known;
  const center = findSigunguCenter(key);
  return {
    code: key,
    name: center?.name ?? key,
    sido: center?.sido ?? "",
    sigunguCd: key,
    center: center ? { lat: center.lat, lng: center.lng } : undefined,
    active: true,
  };
}

export function resolveRegions(codes?: string[]): Region[] {
  const active = getActiveRegions();
  if (!codes || codes.length === 0) return active;
  const picked = codes
    .map((c) => ensureRegion(String(c).trim()))
    .filter((r): r is Region => Boolean(r && r.code));
  return picked.length > 0 ? picked : active;
}

export function regionLabel(code: string, fallback?: string): string {
  const region = ensureRegion(code);
  if (region.sido) return `${region.sido} ${region.name}`;
  return region.name || fallback || code;
}
