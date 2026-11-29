import type { Candidate, UpsertResult } from "../types";
import type { CandidateStore } from "./types";
import { mergeCandidate, sortCandidates } from "./types";
import { HttpError, requestWithRetry } from "../http";

type FirestoreValue =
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

  constructor(
    projectId: string,
    private readonly apiKey: string,
    collection = process.env.FIREBASE_COLLECTION ?? "nongji_candidates",
  ) {
    this.baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId,
    )}/databases/(default)/documents/${encodeURIComponent(collection)}`;
  }

  private url(path = ""): string {
    const suffix = path ? `/${encodeURIComponent(path)}` : "";
    return `${this.baseUrl}${suffix}?key=${encodeURIComponent(this.apiKey)}`;
  }

  private toCandidate(doc: FirestoreDocument): Candidate | null {
    if (!doc.fields) return null;
    const data = decodeFields(doc.fields) as unknown as Candidate;
    if (!data || typeof data.id !== "string") return null;
    return data;
  }

  async upsert(candidates: Candidate[]): Promise<UpsertResult> {
    let inserted = 0;
    let updated = 0;

    for (const candidate of candidates) {
      const existing = await this.get(candidate.id);
      const merged = existing ? mergeCandidate(existing, candidate) : { ...candidate, seenCount: candidate.seenCount || 1 };
      await requestWithRetry(
        this.url(candidate.id),
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fields: encodeFields(merged as unknown as Record<string, unknown>) }),
        },
        { timeoutMs: 10000, retries: 2 },
      );
      if (existing) updated += 1;
      else inserted += 1;
    }

    return { inserted, updated, total: inserted + updated };
  }

  async list(): Promise<Candidate[]> {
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

    return sortCandidates(results);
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
