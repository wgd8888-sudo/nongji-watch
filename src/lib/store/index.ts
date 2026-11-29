import type { CandidateStore } from "./types";
import { LocalJsonStore } from "./local";
import { FirestoreStore } from "./firestore";

export interface StoreInfo {
  kind: CandidateStore["kind"];
  name: string;
  detail: string;
  configured: boolean;
}

let cached: CandidateStore | null = null;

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

/** 테스트/설정 변경 시 캐시 초기화 */
export function resetStoreCache(): void {
  cached = null;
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

export type { CandidateStore } from "./types";
export { mergeCandidate, sortCandidates } from "./types";
