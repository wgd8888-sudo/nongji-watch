import { promises as fs } from "node:fs";
import path from "node:path";
import { BaseRegionSyncStore, sameRegionSyncState, type RegionSyncRecord } from "./region-sync";

interface RegionSyncFile {
  version: 1;
  updatedAt: string;
  regions: Record<string, RegionSyncRecord>;
}

/**
 * 로컬 JSON 파일 기반 시군구 캐시 (Firebase 환경변수 미설정 시 폴백).
 * 개발·테스트에서 Firestore 없이도 24시간 캐시/동시 실행 락이 동일하게 동작한다.
 */
export class LocalRegionSyncStore extends BaseRegionSyncStore {
  readonly kind = "local" as const;

  private cache: Record<string, RegionSyncRecord> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private memoryOnly = false;

  constructor(
    private readonly filePath = process.env.LOCAL_REGION_SYNC_PATH ??
      path.join(process.cwd(), ".data", "region-sync.json"),
    ttlMs?: number,
    lockMs?: number,
  ) {
    super(ttlMs, lockMs);
  }

  get location(): string {
    return this.filePath;
  }

  private async load(): Promise<Record<string, RegionSyncRecord>> {
    if (this.cache) return this.cache;
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as RegionSyncFile;
      this.cache = parsed.regions ?? {};
    } catch {
      this.cache = {};
    }
    return this.cache;
  }

  private async persist(): Promise<void> {
    if (this.memoryOnly || !this.cache) return;
    try {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const payload: RegionSyncFile = {
        version: 1,
        updatedAt: new Date().toISOString(),
        regions: this.cache,
      };
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(payload, null, 2), "utf8");
      await fs.rename(tmp, this.filePath);
    } catch {
      this.memoryOnly = true;
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  protected async putIfUnchanged(
    sigunguCd: string,
    next: RegionSyncRecord,
    expected: RegionSyncRecord | null,
  ): Promise<boolean> {
    return this.enqueue(async () => {
      const store = await this.load();
      if (!sameRegionSyncState(store[sigunguCd] ?? null, expected)) return false;
      store[sigunguCd] = next;
      await this.persist();
      return true;
    });
  }

  protected async put(sigunguCd: string, next: RegionSyncRecord): Promise<void> {
    await this.enqueue(async () => {
      const store = await this.load();
      store[sigunguCd] = next;
      await this.persist();
    });
  }

  async get(sigunguCd: string): Promise<RegionSyncRecord | null> {
    const store = await this.load();
    return store[sigunguCd] ?? null;
  }

  async list(): Promise<RegionSyncRecord[]> {
    const store = await this.load();
    return Object.values(store).sort((a, b) => a.sigunguCd.localeCompare(b.sigunguCd));
  }
}

/** 테스트·단기 실행용 메모리 캐시 (프로세스가 끝나면 사라진다) */
export class MemoryRegionSyncStore extends BaseRegionSyncStore {
  readonly kind = "memory" as const;
  private readonly regions = new Map<string, RegionSyncRecord>();

  protected async putIfUnchanged(
    sigunguCd: string,
    next: RegionSyncRecord,
    expected: RegionSyncRecord | null,
  ): Promise<boolean> {
    if (!sameRegionSyncState(this.regions.get(sigunguCd) ?? null, expected)) return false;
    this.regions.set(sigunguCd, next);
    return true;
  }

  protected async put(sigunguCd: string, next: RegionSyncRecord): Promise<void> {
    this.regions.set(sigunguCd, next);
  }

  async get(sigunguCd: string): Promise<RegionSyncRecord | null> {
    return this.regions.get(sigunguCd) ?? null;
  }

  async list(): Promise<RegionSyncRecord[]> {
    return [...this.regions.values()].sort((a, b) => a.sigunguCd.localeCompare(b.sigunguCd));
  }
}
