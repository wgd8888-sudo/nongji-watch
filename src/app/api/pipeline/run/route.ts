import { POST as runPipelinePost } from "../route";

/**
 * `/api/pipeline/run` — 파이프라인 실행 별칭 경로.
 * 운영 문서·외부 스케줄러에서 쓰는 주소를 함께 지원한다.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  return runPipelinePost(request);
}
