import type { Candidate, UpsertResult } from "../types";
import type { CandidateStore, UpsertOptions } from "./types";
import { mergeCandidate, sortCandidates } from "./types";
import { sanitizeCandidate, sanitizeCandidates } from "./sanitize";
import { HttpError, requestWithRetry } from "../http";

export type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values: FirestoreValue[] } }
  | { mapValue: { fields: Record<string, FirestoreValue> } };

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}

interface FirestoreListResponse {
  documents?: FirestoreDocument[];
  nextPageToken?: string;
}

export function encodeValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === "string") return { stringValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  return {
    mapValue: { fields: encodeFields(value as Record<string, unknown>) },
  };
}

export function encodeFields(record: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) continue;
    fields[key] = encodeValue(value);
  }
  return fields;
}

export function decodeValue(value: FirestoreValue | undefined): unknown {
  if (!value) return null;
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("stringValue" in value) return value.stringValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("arrayValue" in value) return (value.arrayValue.values ?? []).map(decodeValue);
  if ("mapValue" in value) return decodeFields(value.mapValue.fields ?? {});
  return null;
}

export function decodeFields(fields: Record<string, FirestoreValue>): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    record[key] = decodeValue(value);
  }
  return record;
}

/**
 * Firebase Firestore REST 저장소 (Spark 무료 플랜 호환).
 * 웹 API 키 + 보안 규칙으로 접근하며, 서비스 계정 키가 필요 없다.
 * 컬렉션 문서 ID = 후보 id(PNU).
 */
export class FirestoreStore implements CandidateStore {
  readonly kind = "firestore" as const;
  readonly name = "Firebase Firestore";

  private readonly baseUrl: string;
  private readonly projectId: string;
  private readonly collection: string;
  /**
   * 같은 서버 인스턴스에서 짧은 시간에 반복 조회할 때 Firestore 읽기 한도를 아낀다.
   * 저장이 일어나면 즉시 무효화한다.
   */
  private listCache: { at: number; data: Candidate[] } | null = null;
  private static readonly LIST_CACHE_MS = 30_000;

  constructor(
    projectId: string,
    private readonly apiKey: string,
    collection = process.env.FIREBASE_COLLECTION ?? "nongji_candidates",
  ) {
    this.projectId = projectId;
    this.collection = collection;
    this.baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId,
    )}/databases/(default)/documents/${encodeURIComponent(collection)}`;
  }

  private url(path = ""): string {
    const suffix = path ? `/${encodeURIComponent(path)}` : "";
    return `${this.baseUrl}${suffix}?key=${encodeURIComponent(this.apiKey)}`;
  }

  private documentName(id: string): string {
    return `projects/${this.projectId}/databases/(default)/documents/${this.collection}/${id}`;
  }

  private toCandidate(doc: FirestoreDocument): Candidate | null {
    if (!doc.fields) return null;
    const data = decodeFields(doc.fields) as unknown as Candidate & { recordType?: string };
    if (!data || typeof data.id !== "string") return null;
    // 같은 컬렉션에 대체 저장된 시군구 캐시 문서(_region_sync_*)는 후보가 아니다.
    if (data.recordType === "region_sync") return null;
    // 목업 시절 가짜 필지가 남아 있어도 읽기 시점에 떼어낸다(문서는 보존).
    return sanitizeCandidate(data);
  }

  /**
   * UPSERT: 기존 후보는 한 번에 목록으로 읽어 병합하고, 쓰기는 Firestore batch commit으로 묶는다.
   * (건당 GET+PATCH 직렬 호출은 50건에 20초 이상 걸려 서버리스 시간 예산을 잠식했다)
   */
  async upsert(candidates: Candidate[], options: UpsertOptions = {}): Promise<UpsertResult> {
    if (candidates.length === 0) return { inserted: 0, updated: 0, total: 0 };
    const incrementSeen = options.incrementSeen !== false;

    let existingById = new Map<string, Candidate>();
    try {
      // 병합 기준은 항상 최신 문서여야 하므로 목록 캐시를 무시하고 다시 읽는다.
      this.listCache = null;
      const existing = await this.list();
      existingById = new Map(existing.map((candidate) => [candidate.id, candidate]));
    } catch {
      // 목록 조회 실패 시 신규로 취급한다 (중복 방지는 다음 실행에서 회복된다)
    }

    let inserted = 0;
    let updated = 0;
    const writes = candidates.map((candidate) => {
      const existing = existingById.get(candidate.id);
      const merged = existing
        ? mergeCandidate(existing, candidate, incrementSeen)
        : { ...candidate, seenCount: candidate.seenCount || 1 };
      if (existing) updated += 1;
      else inserted += 1;
      return {
        update: {
          name: this.documentName(candidate.id),
          fields: encodeFields(merged as unknown as Record<string, unknown>),
        },
      };
    });

    this.listCache = null;

    const chunkSize = 400;
    for (let i = 0; i < writes.length; i += chunkSize) {
      const chunk = writes.slice(i, i + chunkSize);
      await requestWithRetry(
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          this.projectId,
        )}/databases/(default)/documents:commit?key=${encodeURIComponent(this.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ writes: chunk }),
        },
        { timeoutMs: 15000, retries: 2 },
      );
    }

    return { inserted, updated, total: inserted + updated };
  }

  async list(): Promise<Candidate[]> {
    const cachedList = this.listCache;
    if (cachedList && Date.now() - cachedList.at < FirestoreStore.LIST_CACHE_MS) {
      return cachedList.data;
    }

    const results: Candidate[] = [];
    let pageToken: string | undefined;

    for (let page = 0; page < 10; page += 1) {
      const params = new URLSearchParams({ key: this.apiKey, pageSize: "300" });
      if (pageToken) params.set("pageToken", pageToken);
      const data = await requestWithRetry(
        `${this.baseUrl}?${params.toString()}`,
        { headers: { Accept: "application/json" } },
        { timeoutMs: 10000, retries: 2 },
      ).then((r) => r.json() as Promise<FirestoreListResponse>);

      for (const doc of data.documents ?? []) {
        const candidate = this.toCandidate(doc);
        if (candidate) results.push(candidate);
      }

      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }

    const sorted = sortCandidates(sanitizeCandidates(results));
    this.listCache = { at: Date.now(), data: sorted };
    return sorted;
  }

  async get(id: string): Promise<Candidate | null> {
    try {
      const response = await requestWithRetry(
        this.url(id),
        { headers: { Accept: "application/json" } },
        { timeoutMs: 10000, retries: 1 },
      );
      const doc = (await response.json()) as FirestoreDocument;
      return this.toCandidate(doc);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return null;
      throw error;
    }
  }

  async clear(): Promise<number> {
    this.listCache = null;
    const candidates = await this.list();
    for (const candidate of candidates) {
      await requestWithRetry(
        this.url(candidate.id),
        { method: "DELETE" },
        { timeoutMs: 10000, retries: 1 },
      );
    }
    return candidates.length;
  }
}
