/**
 * 공공데이터포털(response/header/body) 응답 파서.
 *
 * `_type=json`으로 받은 JSON을 우선 처리하고, JSON이 없으면 기존 XML 파서로 넘어간다.
 * (건축HUB 응답은 항목이 중첩 태그로 오는 경우가 있어 JSON 쪽이 안전하다)
 */
import { parseXmlItems, parseXmlValue } from "./xml";

export interface DataGoKrItems {
  resultCode: string | null;
  resultMsg: string | null;
  totalCount: number;
  items: Record<string, string>[];
  /** 어느 형식으로 해석했는지 */
  format: "json" | "xml";
}

function toRecord(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (raw === null || raw === undefined) continue;
    record[key] = typeof raw === "object" ? JSON.stringify(raw) : String(raw);
  }
  return record;
}

function fromJson(text: string): DataGoKrItems | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const response = (parsed as { response?: Record<string, unknown> })?.response;
  if (!response) return null;

  const header = (response.header ?? {}) as Record<string, unknown>;
  const body = (response.body ?? {}) as Record<string, unknown>;
  const rawItems = (body.items as Record<string, unknown> | undefined)?.item;

  const list = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];
  const items = list
    .map((entry) => toRecord(entry))
    .filter((entry): entry is Record<string, string> => entry !== null);

  return {
    resultCode: header.resultCode !== undefined ? String(header.resultCode) : null,
    resultMsg: header.resultMsg !== undefined ? String(header.resultMsg) : null,
    totalCount: Number(body.totalCount ?? items.length) || 0,
    items,
    format: "json",
  };
}

function fromXml(text: string): DataGoKrItems {
  const items = parseXmlItems(text);
  return {
    resultCode: parseXmlValue(text, "resultCode"),
    resultMsg: parseXmlValue(text, "resultMsg"),
    totalCount: Number(parseXmlValue(text, "totalCount") ?? items.length) || 0,
    items,
    format: "xml",
  };
}

export function parseDataGoKrItems(text: string): DataGoKrItems {
  return fromJson(text) ?? fromXml(text);
}
