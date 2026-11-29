import { NextResponse } from "next/server";
import { parseDataGoKrItems } from "@/lib/publicdata";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * 임시 연동 진단용 라우트 (검증 후 삭제).
 * - `?q=검색어` : 카카오 키워드 검색
 * - `?reg=1&sgg=43750&bjd=25330&bun=0379&ji=0000` : 건축물대장 표제부
 * - 그 외 : 건축HUB 건축인허가정보
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = (name: string, fallback = "") => url.searchParams.get(name) ?? fallback;

  // ── 카카오 키워드 검색 ────────────────────────────────
  if (url.searchParams.get("q")) {
    const key = process.env.KAKAO_REST_API_KEY;
    if (!key) return NextResponse.json({ ok: false, error: "KAKAO_REST_API_KEY 미설정" });
    const params = new URLSearchParams({ query: q("q"), size: "5" });
    if (q("x")) params.set("x", q("x"));
    if (q("y")) params.set("y", q("y"));
    const response = await fetch(`https://dapi.kakao.com/v2/local/search/keyword.json?${params}`, {
      headers: { Authorization: `KakaoAK ${key}` },
      cache: "no-store",
    });
    const data = (await response.json()) as { documents?: unknown[] };
    return NextResponse.json({ ok: response.ok, status: response.status, count: data.documents?.length ?? 0, documents: data.documents ?? [] });
  }

  const key = process.env.DATA_GO_KR_API_KEY;
  if (!key) return NextResponse.json({ ok: false, error: "DATA_GO_KR_API_KEY 미설정" });

  // ── 건축물대장 표제부 ────────────────────────────────
  if (url.searchParams.get("reg")) {
    const params = new URLSearchParams({
      serviceKey: key,
      sigunguCd: q("sgg", "43750"),
      bjdongCd: q("bjd", "25330"),
      platGbCd: q("platGbCd", "0"),
      bun: q("bun", "0379"),
      ji: q("ji", "0000"),
      numOfRows: "10",
      pageNo: "1",
      _type: "json",
    });
    const response = await fetch(
      `https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo?${params.toString()}`,
      { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000), cache: "no-store" },
    );
    const text = await response.text();
    const parsed = parseDataGoKrItems(text);
    return NextResponse.json({
      ok: true,
      status: response.status,
      format: parsed.format,
      resultCode: parsed.resultCode,
      resultMsg: parsed.resultMsg,
      itemCount: parsed.items.length,
      items: parsed.items.map((item) => ({
        bldNm: item.bldNm,
        dongNm: item.dongNm,
        mainPurpsCdNm: item.mainPurpsCdNm,
        etcPurps: item.etcPurps,
        platArea: item.platArea,
        totArea: item.totArea,
        archArea: item.archArea,
        grndFlrCnt: item.grndFlrCnt,
        useAprDay: item.useAprDay,
        pmsDay: item.pmsDay,
        pmsGbCdNm: item.pmsGbCdNm,
        platPlc: item.platPlc,
        newPlatPlc: item.newPlatPlc,
      })),
      sample: text.replace(/\s+/g, " ").slice(0, 300),
    });
  }

  // ── 건축인허가 ────────────────────────────────────
  const params = new URLSearchParams({
    serviceKey: key,
    sigunguCd: q("sgg", "43750"),
    bjdongCd: q("bjd", "25000"),
    numOfRows: q("rows", "10"),
    pageNo: q("page", "1"),
    _type: "json",
  });
  for (const name of ["platGbCd", "bun", "ji", "startDate", "endDate"]) {
    const value = url.searchParams.get(name);
    if (value) params.set(name, value);
  }

  try {
    const response = await fetch(
      `https://apis.data.go.kr/1613000/ArchPmsHubService/getApBasisOulnInfo?${params.toString()}`,
      { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000), cache: "no-store" },
    );
    const text = await response.text();
    const parsed = parseDataGoKrItems(text);
    return NextResponse.json({
      ok: true,
      status: response.status,
      format: parsed.format,
      resultCode: parsed.resultCode,
      resultMsg: parsed.resultMsg,
      totalCount: parsed.totalCount,
      itemCount: parsed.items.length,
      items: parsed.items.slice(0, 40).map((item) => ({
        bjdongCd: item.bjdongCd,
        platGbCd: item.platGbCd,
        platPlc: item.platPlc,
        bun: item.bun,
        ji: item.ji,
        bldNm: item.bldNm,
        mainPurpsCdNm: item.mainPurpsCdNm,
        archPmsDay: item.archPmsDay,
        useAprDay: item.useAprDay,
        platArea: item.platArea,
        pmsGbCdNm: item.pmsGbCdNm,
      })),
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "호출 실패" });
  }
}
