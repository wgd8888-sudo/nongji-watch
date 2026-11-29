/**
 * PNU(필지고유번호) 19자리 유틸
 *
 * 구성: 법정동코드 10 + 산여부 1 + 본번 4 + 부번 4 = 19자리
 * 예) 4372025000200010001
 */
import type { BuildingRecord } from "./types";

export interface ParsedPnu {
  pnu: string;
  legalDongCode: string;
  sigunguCode: string;
  /** 산 여부: "1"=일반, "2"=산 */
  mountainCode: "1" | "2";
  isMountain: boolean;
  bonbeon: number;
  bubeon: number;
  /** "123-4" 형식 지번 (부번 0이면 "123") */
  jibun: string;
}

export function normalizePnu(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/[^0-9]/g, "");
  return digits.length === 19 ? digits : null;
}

export function isValidPnu(raw: string | null | undefined): boolean {
  return normalizePnu(raw) !== null;
}

export function buildPnu(params: {
  legalDongCode: string;
  mountain?: boolean;
  bonbeon: number | string;
  bubeon?: number | string;
}): string {
  const legalDongCode = String(params.legalDongCode).replace(/[^0-9]/g, "").padStart(10, "0").slice(0, 10);
  const mountainCode = params.mountain ? "2" : "1";
  const bonbeon = String(Number(params.bonbeon) || 0).padStart(4, "0").slice(-4);
  const bubeon = String(Number(params.bubeon) || 0).padStart(4, "0").slice(-4);
  return `${legalDongCode}${mountainCode}${bonbeon}${bubeon}`;
}

export function parsePnu(raw: string | null | undefined): ParsedPnu | null {
  const pnu = normalizePnu(raw);
  if (!pnu) return null;
  const legalDongCode = pnu.slice(0, 10);
  const mountainCode = pnu.slice(10, 11) as "1" | "2";
  const bonbeon = Number(pnu.slice(11, 15));
  const bubeon = Number(pnu.slice(15, 19));
  return {
    pnu,
    legalDongCode,
    sigunguCode: legalDongCode.slice(0, 5),
    mountainCode: mountainCode === "2" ? "2" : "1",
    isMountain: mountainCode === "2",
    bonbeon,
    bubeon,
    jibun: bubeon > 0 ? `${bonbeon}-${bubeon}` : `${bonbeon}`,
  };
}

/** 지번 문자열("123-4", "산 123") → 본번/부번/산여부 */
export function parseJibun(raw: string): { bonbeon: number; bubeon: number; mountain: boolean } {
  const text = String(raw ?? "").replace(/\s+/g, " ").trim();
  const mountain = /^산\b|^산/.test(text);
  const cleaned = text.replace(/^산\s*/, "").replace(/[^0-9-]/g, "");
  const [b, u] = cleaned.split("-");
  return {
    bonbeon: Number(b) || 0,
    bubeon: Number(u) || 0,
    mountain,
  };
}

export function samePnu(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizePnu(a);
  const nb = normalizePnu(b);
  return na !== null && nb !== null && na === nb;
}

/**
 * 건축물 레코드의 PNU를 확정한다.
 * 1) 원천 PNU가 유효하면 그대로
 * 2) 없으면 법정동코드 + 지번으로 생성
 */
export function ensurePnu(record: Pick<BuildingRecord, "pnu" | "legalDongCode" | "jibun">): string | null {
  const direct = normalizePnu(record.pnu);
  if (direct) return direct;
  const legalDongCode = String(record.legalDongCode ?? "").replace(/[^0-9]/g, "");
  if (legalDongCode.length !== 10) return null;
  const { bonbeon, bubeon, mountain } = parseJibun(record.jibun);
  if (bonbeon <= 0) return null;
  return buildPnu({ legalDongCode, mountain, bonbeon, bubeon });
}

/** 저장소 문서 ID로 안전하게 쓸 수 있는 키 */
export function toSafeId(value: string): string {
  return value.replace(/[^0-9A-Za-z_-]/g, "-").slice(0, 120);
}
