/**
 * 공공데이터포털 XML 응답 최소 파서
 * (JSON 응답이 없는 오퍼레이션을 위한 방어적 처리 — 완전한 XML 파서가 아니다)
 */

export function decodeXmlEntities(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&");
}

/** <item> 블록을 객체 배열로 변환 */
export function parseXmlItems(xml: string): Record<string, string>[] {
  const items: Record<string, string>[] = [];
  const itemBlocks = xml.match(/<item>([\s\S]*?)<\/item>/g) ?? [];
  for (const block of itemBlocks) {
    const record: Record<string, string> = {};
    const tagRegex = /<([A-Za-z0-9_]+)>([\s\S]*?)<\/\1>/g;
    let match: RegExpExecArray | null;
    while ((match = tagRegex.exec(block)) !== null) {
      record[match[1]] = decodeXmlEntities(match[2].trim());
    }
    items.push(record);
  }
  return items;
}

/** 단일 값 태그 조회 (totalCount, resultCode 등) */
export function parseXmlValue(xml: string, tag: string): string | null {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  return match ? decodeXmlEntities(match[1].trim()) : null;
}
