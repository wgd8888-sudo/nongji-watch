import {
  DEFAULT_MONTHS,
  DEFAULT_MAX_PLAT_AREA_M2,
  DEFAULT_MIN_PLAT_AREA_M2,
  DEFAULT_RADIUS_M,
  MAX_MONTHS,
  MAX_RADIUS_M,
  MIN_MONTHS,
  MIN_RADIUS_M,
} from "../constants";
import { getActiveRegions } from "./regions";
import type { PipelineOptions } from "../types";

function toInt(value: unknown, fallback: number): number {
  if (typeof value === "number") return Number.isFinite(value) ? Math.trunc(value) : fallback;
  const text = String(value ?? "").trim();
  if (text === "") return fallback;
  const n = Number(text);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function todayISO(now: Date = new Date()): string {
  // Asia/Seoul 기준 YYYY-MM-DD
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(now);
}

export function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
  );
}

/**
 * 입력값을 안전한 파이프라인 옵션으로 정규화한다.
 * 범위를 벗어난 값은 기본값 또는 경계값으로 보정한다.
 */
export function normalizeOptions(input: Partial<PipelineOptions> = {}): PipelineOptions {
  const baseDate =
    typeof input.baseDate === "string" && isValidISODate(input.baseDate)
      ? input.baseDate
      : todayISO();

  const months = clamp(toInt(input.months, DEFAULT_MONTHS), MIN_MONTHS, MAX_MONTHS);

  let minPlat = toInt(input.minPlatAreaM2, DEFAULT_MIN_PLAT_AREA_M2);
  let maxPlat = toInt(input.maxPlatAreaM2, DEFAULT_MAX_PLAT_AREA_M2);
  if (minPlat < 1) minPlat = 1;
  if (maxPlat < 1) maxPlat = DEFAULT_MAX_PLAT_AREA_M2;
  if (minPlat > maxPlat) [minPlat, maxPlat] = [maxPlat, minPlat];

  const radiusM = clamp(toInt(input.radiusM, DEFAULT_RADIUS_M), MIN_RADIUS_M, MAX_RADIUS_M);

  const defaults = getActiveRegions().map((r) => r.code);
  const rawCodes = Array.isArray(input.regionCodes) ? input.regionCodes : [];
  const regionCodes =
    rawCodes.length > 0 ? Array.from(new Set(rawCodes.map((c) => String(c).trim()).filter(Boolean))) : defaults;

  return {
    baseDate,
    months,
    regionCodes,
    minPlatAreaM2: minPlat,
    maxPlatAreaM2: maxPlat,
    radiusM,
    forceMock: Boolean(input.forceMock),
  };
}
