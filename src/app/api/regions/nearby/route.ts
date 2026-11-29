import { NextResponse } from "next/server";
import { resolveRegionFromCoords } from "@/lib/adapters/kakao-region";
import { findNearbyRegions, isInKorea, KOREA_BOUNDS } from "@/lib/nearby";
import { DEFAULT_REGION_CODES, ensureRegion } from "@/lib/config/regions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * `GET /api/regions/nearby?lat=36.939&lng=127.690`
 *
 * 접속자 위·경도를 카카오 로컬 `coord2regioncode`로 판별해 현재 시군구를 확정하고,
 * 전국 시군구 중심 좌표 기준으로 가까운 순 인근 시군구(반경 40km·최대 4곳)를 돌려준다.
 * 추가 과금 없음: 카카오 REST 키(무료 한도 내)와 정적 좌표 표만 쓴다.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  const limit = Number(url.searchParams.get("limit") ?? 4);
  const radiusKm = Number(url.searchParams.get("radiusKm") ?? 40);
  /** 좌표 없이 코드만으로 조회(진단·테스트용) */
  const codeParam = url.searchParams.get("code");

  const defaults = DEFAULT_REGION_CODES.map((code) => {
    const region = ensureRegion(code);
    return { code: region.code, name: region.name, sido: region.sido };
  });

  if (codeParam) {
    const result = findNearbyRegions(
      Number.isFinite(lat) ? lat : 36.939,
      Number.isFinite(lng) ? lng : 127.69,
      { currentCode: codeParam, limit, radiusKm },
    );
    return NextResponse.json({
      ok: true,
      located: Boolean(result.current),
      source: "code",
      current: result.current,
      nearby: result.nearby,
      approximated: result.approximated,
      extended: result.extended,
      radiusKm,
      limit,
      fallback: defaults,
    });
  }

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json(
      {
        ok: false,
        located: false,
        error: "lat·lng 쿼리 파라미터가 필요합니다.",
        current: null,
        nearby: [],
        fallback: defaults,
      },
      { status: 400 },
    );
  }

  if (!isInKorea(lat, lng)) {
    return NextResponse.json({
      ok: false,
      located: false,
      reason: "outside_korea",
      error: `대한민국 범위를 벗어난 좌표입니다 (위도 ${KOREA_BOUNDS.minLat}~${KOREA_BOUNDS.maxLat}, 경도 ${KOREA_BOUNDS.minLng}~${KOREA_BOUNDS.maxLng}).`,
      current: null,
      nearby: [],
      fallback: defaults,
    });
  }

  const lookup = await resolveRegionFromCoords(lat, lng, process.env.KAKAO_REST_API_KEY);
  const currentCode = lookup.ok ? lookup.region?.code ?? null : null;
  const result = findNearbyRegions(lat, lng, { currentCode, limit, radiusKm });

  // 카카오 판별이 실패해도 시군구 중심 좌표로 최근접 추정해 계속 쓸 수 있게 한다.
  const current = result.current
    ? {
        ...result.current,
        dongName: lookup.region?.dongName ?? null,
        detectedBy: lookup.ok ? "kakao" : "approx",
      }
    : null;

  return NextResponse.json({
    ok: Boolean(current),
    located: Boolean(current),
    source: lookup.ok ? "kakao" : "approx",
    reason: lookup.ok ? undefined : lookup.reason,
    message: lookup.ok ? undefined : lookup.message,
    current,
    nearby: result.nearby,
    approximated: result.approximated,
    extended: result.extended,
    radiusKm,
    limit,
    /** 거리는 시군구 중심점 간 직선거리(근사) */
    distanceBasis: "sigungu_center",
    fallback: defaults,
  });
}
