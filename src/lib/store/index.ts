import type { CandidateStore } from "./types";
import { LocalJsonStore } from "./local";
import { FirestoreStore } from "./firestore";
import type { RegionSyncStore } from "./region-sync";
import { LocalRegionSyncStore } from "./region-sync-local";
import { FirestoreRegionSyncStore } from "./region-sync-firestore";

export interface StoreInfo {
  kind: CandidateStore["kind"];
  name: string;
  detail: string;
  configured: boolean;
}

let cached: CandidateStore | null = null;
let cachedSync: RegionSyncStore | null = null;

/** FIREBASE_PROJECT_ID + FIREBASE_API_KEY 가 있으면 Firestore, 없으면 로컬 JSON */
export function createStore(): CandidateStore {
  if (cached) return cached;

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const apiKey = process.env.FIREBASE_API_KEY?.trim();

  if (projectId && apiKey) {
    cached = new FirestoreStore(projectId, apiKey, process.env.FIREBASE_COLLECTION);
  } else {
    cached = new LocalJsonStore();
  }
  return cached;
}

/**
 * 시군구 24시간 캐시 저장소.
 * 후보 저장소와 같은 Firestore 프로젝트를 쓰되 컬렉션은 분리한다(nongji_region_sync).
 */
export function createRegionSync(): RegionSyncStore {
  if (cachedSync) return cachedSync;

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const apiKey = process.env.FIREBASE_API_KEY?.trim();

  cachedSync =
    projectId && apiKey
      ? new FirestoreRegionSyncStore(projectId, apiKey)
      : new LocalRegionSyncStore();
  return cachedSync;
}

/** 테스트/설정 변경 시 캐시 초기화 */
export function resetStoreCache(): void {
  cached = null;
  cachedSync = null;
}

export function getStoreInfo(): StoreInfo {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const apiKey = process.env.FIREBASE_API_KEY?.trim();
  if (projectId && apiKey) {
    return {
      kind: "firestore",
      name: "Firebase Firestore",
      detail: `프로젝트 ${projectId} / 컬렉션 ${process.env.FIREBASE_COLLECTION ?? "nongji_candidates"}`,
      configured: true,
    };
  }
  return {
    kind: "local",
    name: "로컬 JSON 저장소",
    detail: `FIREBASE_PROJECT_ID·FIREBASE_API_KEY 미설정 → ${process.env.LOCAL_STORE_PATH ?? ".data/candidates.json"}`,
    configured: false,
  };
}

export function getRegionSyncInfo(): { kind: RegionSyncStore["kind"]; name: string; detail: string } {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const apiKey = process.env.FIREBASE_API_KEY?.trim();
  if (projectId && apiKey) {
    return {
      kind: "firestore",
      name: "Firestore 시군구 캐시",
      detail: `프로젝트 ${projectId} / 컬렉션 ${process.env.FIREBASE_REGION_SYNC_COLLECTION ?? "nongji_region_sync"}`,
    };
  }
  return {
    kind: "local",
    name: "로컬 시군구 캐시",
    detail: process.env.LOCAL_REGION_SYNC_PATH ?? ".data/region-sync.json",
  };
}

export type { CandidateStore } from "./types";
export { mergeCandidate, sortCandidates } from "./types";
export { sanitizeCandidate, sanitizeCandidates } from "./sanitize";
export type { RegionSyncStore, RegionSyncRecord } from "./region-sync";
