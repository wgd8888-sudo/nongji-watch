import { HttpError, requestWithRetry } from "../http";
import { decodeFields, encodeFields, type FirestoreValue } from "./firestore";
import { BaseRegionSyncStore, sameRegionSyncState, type RegionSyncRecord } from "./region-sync";

interface FirestoreDocument {
  name?: string;
  updateTime?: string;
  fields?: Record<string, FirestoreValue>;
}

interface FirestoreListResponse {
  documents?: FirestoreDocument[];
  nextPageToken?: string;
}

function isPermissionDenied(error: unknown): boolean {
  if (!(error instanceof HttpError)) return false;
  if (error.status === 403) return true;
  return /PERMISSION_DENIED|permission/i.test(error.body ?? "") || /\b403\b/.test(String(error.status));
}

/**
 * Firestore 기반 시군구 24시간 캐시.
 * 서비스 계정 없이 웹 API 키 + 보안 규칙으로 접근한다(Spark 무료 플랜).
 *
 * 기본 컬렉션: nongji_region_sync (FIREBASE_REGION_SYNC_COLLECTION 으로 변경 가능)
 * 후보 컬렉션 외 새 컬렉션의 보안 규칙이 아직 열리지 않아 PERMISSION_DENIED 가 나면,
 * 후보 컬렉션(nongji_candidates)에 `_region_sync_{sigunguCd}` 문서로 자동 대체한다.
 * (기존 저장소 확장 방식 — 규칙 변경 없이도 캐시가 동작해야 서비스가 멈추지 않는다)
 *
 * 동시 실행 락은 문서 updateTime 을 사전조건으로 쓰는 비교 후 쓰기(optimistic concurrency)로
 * 구현한다. 두 요청이 동시에 들어와도 한쪽만 락을 얻고, 다른 쪽은 400/409 로 실패해 건너뛴다.
 */
export class FirestoreRegionSyncStore extends BaseRegionSyncStore {
  readonly kind = "firestore" as const;

  private readonly fallbackCollection: string;
  private readonly projectId: string;
  private activeCollection: string;
  private fallbackActive = false;

  constructor(
    projectId: string,
    private readonly apiKey: string,
    collection = process.env.FIREBASE_REGION_SYNC_COLLECTION ?? "nongji_region_sync",
    ttlMs?: number,
    lockMs?: number,
  ) {
    super(ttlMs, lockMs);
    this.projectId = projectId;
    this.fallbackCollection = process.env.FIREBASE_COLLECTION ?? "nongji_candidates";
    this.activeCollection = collection;
  }

  private documentId(sigunguCd: string): string {
    return this.fallbackActive ? `_region_sync_${sigunguCd}` : sigunguCd;
  }

  private get baseUrl(): string {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      this.projectId,
    )}/databases/(default)/documents/${encodeURIComponent(this.activeCollection)}`;
  }

  private documentName(sigunguCd: string): string {
    return `projects/${this.projectId}/databases/(default)/documents/${this.activeCollection}/${this.documentId(
      sigunguCd,
    )}`;
  }

  /** 권한 오류면 후보 컬렉션으로 갈아타고 한 번만 다시 시도한다. */
  private async withFallback<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (!this.fallbackActive && isPermissionDenied(error) && this.fallbackCollection !== this.activeCollection) {
        this.fallbackActive = true;
        this.activeCollection = this.fallbackCollection;
        return operation();
      }
      throw error;
    }
  }

  private toRecord(doc: FirestoreDocument): RegionSyncRecord | null {
    if (!doc.fields) return null;
    const data = decodeFields(doc.fields) as unknown as RegionSyncRecord;
    if (!data || typeof data.sigunguCd !== "string") return null;
    return data;
  }

  private readDocument(sigunguCd: string): Promise<{ record: RegionSyncRecord; updateTime: string } | null> {
    return this.withFallback(async () => {
      try {
        const response = await requestWithRetry(
          `${this.baseUrl}/${encodeURIComponent(this.documentId(sigunguCd))}?key=${encodeURIComponent(this.apiKey)}`,
          { headers: { Accept: "application/json" } },
          { timeoutMs: 8000, retries: 2 },
        );
        const doc = (await response.json()) as FirestoreDocument;
        const record = this.toRecord(doc);
        if (!record) return null;
        return { record, updateTime: doc.updateTime ?? "" };
      } catch (error) {
        if (error instanceof HttpError && error.status === 404) return null;
        throw error;
      }
    });
  }

  private writeBody(
    sigunguCd: string,
    record: RegionSyncRecord,
    precondition?: { exists: boolean } | { updateTime: string },
  ) {
    return {
      writes: [
        {
          update: {
            name: this.documentName(sigunguCd),
            fields: encodeFields({
              ...(record as unknown as Record<string, unknown>),
              ...(this.fallbackActive ? { recordType: "region_sync", id: `_region_sync_${sigunguCd}` } : {}),
            }),
          },
          ...(precondition ? { currentDocument: precondition } : {}),
        },
      ],
    };
  }

  private commitDocument(sigunguCd: string, body: unknown): Promise<void> {
    return this.withFallback(async () => {
      await requestWithRetry(
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          this.projectId,
        )}/databases/(default)/documents:commit?key=${encodeURIComponent(this.apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
        { timeoutMs: 8000, retries: 1 },
      );
    });
  }

  /** 사전조건(문서 없음 / updateTime 일치)이 맞을 때만 쓴다. 충돌이면 false. */
  private writeWithPrecondition(
    sigunguCd: string,
    record: RegionSyncRecord,
    precondition: { exists: boolean } | { updateTime: string },
  ): Promise<boolean> {
    return this.withFallback(async () => {
      try {
        await this.commitDocument(sigunguCd, this.writeBody(sigunguCd, record, precondition));
        return true;
      } catch (error) {
        // 400 FAILED_PRECONDITION / 409 ABORTED = 다른 요청이 먼저 상태를 바꿈
        if (error instanceof HttpError && error.status >= 400 && error.status < 500 && !isPermissionDenied(error)) {
          return false;
        }
        throw error;
      }
    });
  }

  protected async putIfUnchanged(
    sigunguCd: string,
    next: RegionSyncRecord,
    expected: RegionSyncRecord | null,
  ): Promise<boolean> {
    if (!expected) return this.writeWithPrecondition(sigunguCd, next, { exists: false });

    const current = await this.readDocument(sigunguCd);
    if (!current) return this.writeWithPrecondition(sigunguCd, next, { exists: false });
    if (!sameRegionSyncState(current.record, expected)) return false;
    return this.writeWithPrecondition(sigunguCd, next, { updateTime: current.updateTime });
  }

  protected async put(sigunguCd: string, next: RegionSyncRecord): Promise<void> {
    await this.commitDocument(sigunguCd, this.writeBody(sigunguCd, next));
  }

  async get(sigunguCd: string): Promise<RegionSyncRecord | null> {
    const doc = await this.readDocument(sigunguCd);
    return doc?.record ?? null;
  }

  async list(): Promise<RegionSyncRecord[]> {
    return this.withFallback(async () => {
      const results: RegionSyncRecord[] = [];
      let pageToken: string | undefined;

      for (let page = 0; page < 3; page += 1) {
        const params = new URLSearchParams({ key: this.apiKey, pageSize: "300" });
        if (pageToken) params.set("pageToken", pageToken);
        const data = await requestWithRetry(
          `${this.baseUrl}?${params.toString()}`,
          { headers: { Accept: "application/json" } },
          { timeoutMs: 8000, retries: 2 },
        ).then((response) => response.json() as Promise<FirestoreListResponse>);

        for (const doc of data.documents ?? []) {
          const record = this.toRecord(doc);
          if (record) results.push(record);
        }
        if (!data.nextPageToken) break;
        pageToken = data.nextPageToken;
      }

      return results.sort((a, b) => a.sigunguCd.localeCompare(b.sigunguCd));
    });
  }
}
