/** 지번 주소 문자열에서 법정동명/지번 추출 */
export function parseKoreanAddress(address: string): { legalDongName: string | null; jibun: string | null } {
  const tokens = String(address ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

  let jibun: string | null = null;
  let legalDongName: string | null = null;
  let jibunIndex = -1;

  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const token = tokens[i];
    if (/^산?\d+(-\d+)?(번지)?$/.test(token)) {
      jibun = token.replace(/번지$/, "");
      jibunIndex = i;
      break;
    }
  }

  if (jibunIndex > 0) {
    const candidate = tokens[jibunIndex - 1];
    if (/(리|동|가|읍|면)$/.test(candidate)) legalDongName = candidate;
  }

  return { legalDongName, jibun };
}

/** 지번 표기 정규화: "산 123-4" → "산123-4", "0123-0004" → "123-4" */
export function normalizeJibun(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = String(raw).trim().replace(/\s+/g, "");
  const mountain = text.startsWith("산");
  const cleaned = text.replace(/^산/, "").replace(/[^0-9-]/g, "");
  if (!cleaned) return null;
  const [b, u] = cleaned.split("-");
  const bonbeon = String(Number(b) || 0);
  if (bonbeon === "0") return null;
  const bubeon = u !== undefined ? Number(u) || 0 : 0;
  return `${mountain ? "산" : ""}${bonbeon}${bubeon > 0 ? `-${bubeon}` : ""}`;
}
