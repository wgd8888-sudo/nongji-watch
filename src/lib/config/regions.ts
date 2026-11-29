import type { Region } from "../types";

/**
 * 대상 시군구 설정.
 * 법정동코드 앞 5자리(시군구코드)를 키로 하며, 여기에 추가하면 UI/파이프라인에 바로 반영된다.
 *
 * ※ 시군구코드는 행정안전부 법정동코드의 앞 5자리다. (자주 헷갈리는 충북 코드 정리)
 *   43110 청주시 / 43130 충주시 / 43150 제천시
 *   43720 보은군 / 43730 옥천군 / 43740 영동군 / 43745 증평군
 *   43750 진천군 / 43760 괴산군 / 43770 음성군 / 43800 단양군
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
  // 확장 예시 (비활성): 아래 주석을 풀고 active 값을 조정하면 그대로 조회 대상이 된다.
  // { code: "43130", name: "충주시", sido: "충청북도", sigunguCd: "43130", active: false },
  // { code: "43800", name: "단양군", sido: "충청북도", sigunguCd: "43800", active: false },
  // { code: "43745", name: "증평군", sido: "충청북도", sigunguCd: "43745", active: false },
];

export function getActiveRegions(): Region[] {
  return REGIONS.filter((r) => r.active);
}

export function findRegion(code: string): Region | undefined {
  return REGIONS.find((r) => r.code === code || r.sigunguCd === code);
}

export function resolveRegions(codes?: string[]): Region[] {
  const active = getActiveRegions();
  if (!codes || codes.length === 0) return active;
  const picked = codes
    .map((c) => findRegion(String(c).trim()))
    .filter((r): r is Region => Boolean(r));
  return picked.length > 0 ? picked : active;
}

export function regionLabel(code: string, fallback?: string): string {
  const region = findRegion(code);
  if (region) return `${region.sido} ${region.name}`;
  return fallback ?? code;
}
