export function formatNumber(value: number, digits = 0): string {
  if (!Number.isFinite(value)) return "-";
  return value.toLocaleString("ko-KR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatM2(value: number): string {
  return `${formatNumber(Math.round(value))}㎡`;
}

export function formatPyeong(value: number): string {
  return `${formatNumber(value, 1)}평`;
}

/** ISO 문자열 → "YYYY-MM-DD HH:mm" (Asia/Seoul) */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return "-";
  return iso.slice(0, 10);
}

export function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/**
 * 층수 표기 — 원천(건축물대장)에 층수가 없거나 0이면 `지상 0층` 대신 null을 돌려 표기를 생략한다.
 * 리포트·민원 초안·드로어가 같은 규칙을 쓰도록 한 곳에 둔다.
 */
export function floorTextOf(floorCount: number | null | undefined): string | null {
  const floors = Number(floorCount);
  if (!Number.isFinite(floors) || floors <= 0) return null;
  return `지상 ${floors}층`;
}
