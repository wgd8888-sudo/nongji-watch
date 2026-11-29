/**
 * 외부 API 공통 HTTP 유틸: 타임아웃, 재시도(지수 백오프), 호출 간격 제한
 */

export class HttpError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(message: string, status: number, body = "") {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.body = body;
  }
}

export interface RetryOptions {
  timeoutMs?: number;
  retries?: number;
  baseDelayMs?: number;
  /** 429/5xx 외에 재시도할 상태 코드 */
  retryStatuses?: number[];
}

const DEFAULT_RETRY_STATUSES = [408, 425, 429, 500, 502, 503, 504];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isRetryableStatus(status: number, extra: number[] = []): boolean {
  return DEFAULT_RETRY_STATUSES.includes(status) || extra.includes(status);
}

/** 호출 간 최소 간격을 보장하는 간단한 직렬 리미터 */
export class RateLimiter {
  private nextAllowedAt = 0;
  constructor(private readonly minIntervalMs: number) {}

  async wait(): Promise<void> {
    const now = Date.now();
    const waitMs = this.nextAllowedAt - now;
    if (waitMs > 0) await sleep(waitMs);
    this.nextAllowedAt = Date.now() + this.minIntervalMs;
  }
}

export async function requestWithRetry(
  url: string,
  init: RequestInit = {},
  options: RetryOptions = {},
): Promise<Response> {
  const { timeoutMs = 8000, retries = 2, baseDelayMs = 400, retryStatuses = [] } = options;

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        const error = new HttpError(
          `HTTP ${response.status}${body ? `: ${body.slice(0, 200)}` : ""}`,
          response.status,
          body,
        );
        if (attempt < retries && isRetryableStatus(response.status, retryStatuses)) {
          lastError = error;
          await sleep(baseDelayMs * 2 ** attempt);
          continue;
        }
        throw error;
      }
      return response;
    } catch (error) {
      lastError = error;
      const status = error instanceof HttpError ? error.status : 0;
      const timedOut =
        error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      const retryable =
        timedOut || (status > 0 && isRetryableStatus(status, retryStatuses)) || status === 0;
      if (attempt >= retries || !retryable) break;
      await sleep(baseDelayMs * 2 ** attempt);
    }
  }

  if (lastError instanceof Error) throw lastError;
  throw new Error(`요청 실패: ${url}`);
}

export async function fetchJson<T>(
  url: string,
  init: RequestInit = {},
  options: RetryOptions = {},
): Promise<T> {
  const response = await requestWithRetry(url, init, options);
  return (await response.json()) as T;
}

export async function fetchText(
  url: string,
  init: RequestInit = {},
  options: RetryOptions = {},
): Promise<string> {
  const response = await requestWithRetry(url, init, options);
  return await response.text();
}

/** 지수 백오프 재시도 래퍼 (fetch 이외 작업용) */
export async function withRetry<T>(
  task: () => Promise<T>,
  options: { retries?: number; baseDelayMs?: number } = {},
): Promise<T> {
  const { retries = 2, baseDelayMs = 400 } = options;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      lastError = error;
      if (attempt < retries) await sleep(baseDelayMs * 2 ** attempt);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("작업 실패");
}

export { sleep };
