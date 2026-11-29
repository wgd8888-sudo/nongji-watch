import { GET as pipelineGet, POST as pipelinePost } from "../pipeline/route";

/**
 * `/api/run` — 외부 스케줄러·문서에서 쓰는 짧은 주소.
 * POST: 파이프라인 실행(시군구 24시간 캐시 적용)
 * GET : 시군구 캐시 상태 조회 (외부 API 호출 없음)
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  return pipelinePost(request);
}

export async function GET() {
  return pipelineGet();
}
