import { NextResponse } from "next/server";
import { parseXmlItems, parseXmlValue } from "@/lib/xml";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * 임시 연동 진단용 라우트 (검증 후 삭제).
 * 건축HUB 건축인허가정보를 파라미터 조합별로 호출해 원천 응답을 그대로 확인한다.
 */
export async function GET(request: Request) {
  const key = process.env.DATA_GO_KR_API_KEY;
  if (!key) return NextResponse.json({ ok: false, error: "DATA_GO_KR_API_KEY 미설정" });

  const url = new URL(request.url);
  const q = (name: string, fallback = "") => url.searchParams.get(name) ?? fallback;

  const params = new URLSearchParams({
    serviceKey: key,
    sigunguCd: q("sgg", "43750"),
    bjdongCd: q("bjd", "25000"),
    numOfRows: q("rows", "10"),
    pageNo: q("page", "1"),
  });
  for (const name of ["platGbCd", "bun", "ji", "startDate", "endDate"]) {
    const value = url.searchParams.get(name);
    if (value) params.set(name, value);
  }

  try {
    const response = await fetch(
      `https://apis.data.go.kr/1613000/ArchPmsHubService/getApBasisOulnInfo?${params.toString()}`,
      { headers: { Accept: "application/xml" }, signal: AbortSignal.timeout(12000), cache: "no-store" },
    );
    const text = await response.text();
    const items = parseXmlItems(text);
    return NextResponse.json({
      ok: true,
      status: response.status,
      resultCode: parseXmlValue(text, "resultCode"),
      resultMsg: parseXmlValue(text, "resultMsg"),
      totalCount: parseXmlValue(text, "totalCount"),
      itemCount: items.length,
      firstItem: items[0] ?? null,
      items: items.slice(0, 40).map((item) => ({
        bjdongCd: item.bjdongCd,
        platGbCd: item.platGbCd,
        platPlc: item.platPlc,
        bun: item.bun,
        ji: item.ji,
        bldNm: item.bldNm,
        mainPurpsCdNm: item.mainPurpsCdNm,
        archPmsDay: item.archPmsDay,
        useAprDay: item.useAprDay,
        crtnDay: item.crtnDay,
        platArea: item.platArea,
      })),
      sample: text.replace(/\s+/g, " ").slice(0, 700),
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "호출 실패" });
  }
}
