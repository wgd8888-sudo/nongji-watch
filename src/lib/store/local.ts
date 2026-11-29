import { promises as fs } from "node:fs";
import path from "node:path";
import type { Candidate, UpsertResult } from "../types";
import type { CandidateStore, UpsertOptions } from "./types";
import { mergeCandidate, sortCandidates } from "./types";
import { sanitizeCandidate, sanitizeCandidates } from "./sanitize";

interface StoreFile {
  version: 1;
  updatedAt: string;
  candidates: Record<string, Candidate>;
}

/**
 * 로컬 JSON 파일 저장소 (Firebase 환경변수 미설정 시 폴백).
 * - 프로세스 메모리 캐시 + 파일 영속화
 * - 쓰기 불가 환경(읽기 전용 FS)에서는 메모리 모드로 계속 동작
 */
export class LocalJsonStore implements CandidateStore {
  readonly kind = "local" as const;
  readonly name = "로컬 JSON 저장소";

  private cache: Record<string, Candidate> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private memoryOnly = false;

  constructor(private readonly filePath = process.env.LOCAL_STORE_PATH ?? path.join(process.cwd(), ".data", "candidates.json")) {}

  get location(): string {
    return this.filePath;
  }

  private async load(): Promise<Record<string, Candidate>> {
    if (this.cache) return this.cache;
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as StoreFile;
      this.cache = parsed.candidates ?? {};
    } catch {
      this.cache = {};
    }
    return this.cache;
  }

  private async persist(): Promise<void> {
    if (this.memoryOnly || !this.cache) return;
    try {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const payload: StoreFile = {
        version: 1,
        updatedAt: new Date().toISOString(),
        candidates: this.cache,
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

  async upsert(candidates: Candidate[], options: UpsertOptions = {}): Promise<UpsertResult> {
    return this.enqueue(async () => {
      const incrementSeen = options.incrementSeen !== false;
      const store = await this.load();
      let inserted = 0;
      let updated = 0;

      for (const candidate of candidates) {
        const existing = store[candidate.id];
        if (existing) {
          store[candidate.id] = mergeCandidate(existing, candidate, incrementSeen);
          updated += 1;
        } else {
          store[candidate.id] = { ...candidate, seenCount: candidate.seenCount || 1 };
          inserted += 1;
        }
      }

      await this.persist();
      return { inserted, updated, total: Object.keys(store).length };
    });
  }

  async list(): Promise<Candidate[]> {
    return this.enqueue(async () => {
      const store = await this.load();
      return sortCandidates(sanitizeCandidates(Object.values(store)));
    });
  }

  async get(id: string): Promise<Candidate | null> {
    const store = await this.load();
    const found = store[id];
    return found ? sanitizeCandidate(found) : null;
  }

  async clear(): Promise<number> {
    return this.enqueue(async () => {
      const store = await this.load();
      const count = Object.keys(store).length;
      this.cache = {};
      await this.persist();
      return count;
    });
  }
}
