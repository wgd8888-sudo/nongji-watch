import { NextResponse } from "next/server";
import { resolveLegalDongsAsync } from "@/lib/config/bjdong-dynamic";
import { ensureRegion } from "@/lib/config/regions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * `GET /api/regions/lawdongs?code=43745`
 *
 * 시군구 코드의 순회 대상 법정동(읍·면·동·리) 목록을 돌려준다. 읽기 전용이며 저장소를 건드리지 않는다.
 * 진천·음성은 정적 목록, 그 외는 공공데이터포털 법정동코드 조회(메모리 캐시)를 쓴다.
 * 파이프라인이 어느 법정동을 도는지 확인할 때 쓴다.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = String(url.searchParams.get("code") ?? "").replace(/[^0-9]/g, "").slice(0, 5);

  if (code.length !== 5) {
    return NextResponse.json(
      { ok: false, error: "code(시군구 5자리) 파라미터가 필요합니다." },
      { status: 400 },
    );
  }

  const region = ensureRegion(code);
  const resolution = await resolveLegalDongsAsync(code, {
    apiKey: process.env.DATA_GO_KR_API_KEY,
    searchName: [region.sido, region.name].filter(Boolean).join(" "),
    sido: region.sido,
  });

  return NextResponse.json({
    ok: true,
    code,
    name: region.name,
    sido: region.sido,
    source: resolution.source,
    estimated: resolution.estimated,
    note: resolution.note ?? null,
    total: resolution.dongs.length,
    dongs: resolution.dongs.map((dong) => ({
      bjdongCd: dong.code,
      name: dong.name,
      parent: dong.parent ?? null,
    })),
  });
}
