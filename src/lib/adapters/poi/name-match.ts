/** 상호명 유사도 및 주소 매칭 (지도 POI 후보 판정용) */

const NOISE = /(주식회사|유한회사|\(주\)|（주）|주\)|점|지점|본점|직영점|가맹점)/g;

export function normalizeName(name: string): string {
  return String(name ?? "")
    .replace(NOISE, "")
    .replace(/[\s\-_.,()[\]{}'"·&]/g, "")
    .toLowerCase();
}

/** 문자 bigram Dice 계수 (0~1) */
export function nameSimilarity(a: string, b: string): number {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) {
    return Math.min(0.95, (2 * Math.min(x.length, y.length)) / (x.length + y.length));
  }
  if (x.length < 2 || y.length < 2) return x === y ? 1 : 0;

  const bigrams = (s: string): Map<string, number> => {
    const map = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i += 1) {
      const gram = s.slice(i, i + 2);
      map.set(gram, (map.get(gram) ?? 0) + 1);
    }
    return map;
  };

  const mapX = bigrams(x);
  const mapY = bigrams(y);
  let intersection = 0;
  for (const [gram, countX] of mapX) {
    const countY = mapY.get(gram) ?? 0;
    intersection += Math.min(countX, countY);
  }
  const total = x.length - 1 + (y.length - 1);
  return total > 0 ? (2 * intersection) / total : 0;
}

/** 후보 지번이 주소 문자열에 포함되는지 (예: "성석리 412-3") */
export function addressMatches(
  candidateAddress: string | null | undefined,
  legalDongName: string | null | undefined,
  jibun: string | null | undefined,
): boolean {
  if (!candidateAddress || !jibun) return false;
  const compact = candidateAddress.replace(/\s+/g, "");
  const jibunCompact = jibun.replace(/\s+/g, "");
  // 지번은 숫자 경계까지 확인한다 (예: 379가 1379·3791에 걸리지 않게)
  const escaped = jibunCompact.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!new RegExp(`(^|[^0-9])${escaped}(?![0-9-])`).test(compact)) return false;
  const dong = (legalDongName ?? "").replace(/[0-9]/g, "");
  if (dong) return compact.includes(dong);
  return compact.endsWith(jibunCompact);
}

export interface PoiMatchDecision {
  matched: boolean;
  similarity: number;
  addressMatch: boolean;
  reason: string;
}

/** 주소 후보(지번/도로명) 중 지번이 일치하는 주소를 고른다. */
export function pickMatchingAddress(
  addresses: (string | null | undefined)[],
  legalDongName: string | null | undefined,
  jibun: string | null | undefined,
): string | null {
  const list = addresses.filter((address): address is string => Boolean(address && address.trim()));
  if (list.length === 0) return null;
  return list.find((address) => addressMatches(address, legalDongName, jibun)) ?? list[0];
}

/** 이름 유사도 + 주소/거리 기준으로 실영업 장소 매칭 여부를 판정 */
export function decidePoiMatch(params: {
  queryName: string;
  placeName: string;
  placeAddress: string | null;
  distanceM: number | null;
  legalDongName: string | null;
  jibun: string | null;
  maxDistanceM?: number;
  /** 건축물 상호가 있는지 (없으면 지번 주소 일치만으로 검증) */
  queryHasName?: boolean;
}): PoiMatchDecision {
  const similarity = nameSimilarity(params.queryName, params.placeName);
  const addressMatch = addressMatches(params.placeAddress, params.legalDongName, params.jibun);
  const maxDistance = params.maxDistanceM ?? 200;
  const near = params.distanceM === null ? true : params.distanceM <= maxDistance;
  const hasName = params.queryHasName ?? Boolean(params.queryName?.trim());

  if (addressMatch && !hasName) {
    return { matched: true, similarity, addressMatch, reason: "지번 주소 일치 (상호 미기재)" };
  }
  if (addressMatch && similarity >= 0.3) {
    return { matched: true, similarity, addressMatch, reason: "지번 주소 일치" };
  }
  if (near && similarity >= 0.5) {
    return { matched: true, similarity, addressMatch, reason: `상호 유사도 ${(similarity * 100).toFixed(0)}%` };
  }
  return { matched: false, similarity, addressMatch, reason: "일치하는 장소 없음" };
}
