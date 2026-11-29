/**
 * 조회 기간 계산 (UTC 날짜 단위, 타임존 영향 없음)
 */

export interface DateRange {
  /** YYYY-MM-DD */
  from: string;
  /** YYYY-MM-DD */
  to: string;
}

export function parseISODate(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) throw new Error(`잘못된 날짜 형식: ${value}`);
  const [, y, mo, d] = m;
  return new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
}

export function formatISODate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** 월 단위 이동. 말일이 없으면 해당 월의 마지막 날로 보정한다. */
export function addMonths(date: Date, months: number): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const d = date.getUTCDate();
  const target = new Date(Date.UTC(y, m + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target;
}

/** 기준일로부터 months개월 전 ~ 기준일 */
export function resolveDateRange(baseDate: string, months: number): DateRange {
  const to = parseISODate(baseDate);
  const from = addMonths(to, -Math.abs(months));
  return { from: formatISODate(from), to: formatISODate(to) };
}

/** YYYY-MM-DD 문자열 비교 (포함) */
export function isWithinRange(date: string, range: DateRange): boolean {
  return date >= range.from && date <= range.to;
}

/** YYYY-MM-DD → YYYYMMDD (공공데이터포털 파라미터) */
export function compactDate(value: string): string {
  return value.replace(/-/g, "");
}
