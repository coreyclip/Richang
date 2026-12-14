// Installed content pack: stored in IndexedDB, merged into the game data once at startup (see main.tsx).
// Must run before App (and every module that derives tables from WORDS/SCENES) is imported.
import splitsJson from './segment-splits.json';
import { mergePack, validatePack, PACK_THEME } from './packCore';
import { PACK_CHARS } from './hanzi';
import { SCENES } from './scenes';
import { SITUATIONS } from '../game/situations';
import { WORDS, WORD_BY_RANK, TIER_LIMITS, addTheme } from './words';

export interface PackStatus {
  pack: { id: string; name: string; words: number; scenes: number } | null;
  error: string | null;
  priority: number[];
  /** Ranks the pack says the learner already knows (from Anki). */
  known: number[];
}

export const PACK_STATUS: PackStatus = { pack: null, error: null, priority: [], known: [] };

/** Set once App starts loading: a pack that arrives later (slow IndexedDB) is not merged into live tables. */
let closed = false;
export function closePacks(): void { closed = true; }

const DB = 'richang-packs';
const STORE = 'packs';
const KEY = 'current';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = op(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result as T);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export async function getStoredPack(): Promise<unknown | null> {
  return (await tx<unknown>('readonly', (s) => s.get(KEY))) ?? null;
}

export async function storePack(raw: unknown): Promise<void> {
  await tx('readwrite', (s) => s.put(raw, KEY));
  try { await navigator.storage?.persist?.(); } catch { /* best effort */ }
}

export async function removeStoredPack(): Promise<void> {
  await tx('readwrite', (s) => s.delete(KEY));
}

export const SITUATION_IDS = (): Set<string> => new Set(SITUATIONS.map((s) => s.id));

/** Load and merge the stored pack. Never throws: on any problem nothing is merged and the error is recorded. */
export async function initPacks(): Promise<PackStatus> {
  try {
    if (typeof indexedDB === 'undefined') return PACK_STATUS;
    const raw = await getStoredPack();
    if (raw == null) return PACK_STATUS;
    if (closed) { PACK_STATUS.error = 'pack storage was too slow to open; restart the app'; return PACK_STATUS; }
    const check = validatePack(raw, SITUATION_IDS());
    if (!check.ok) { PACK_STATUS.error = check.error; return PACK_STATUS; }
    const { pack } = check;
    const res = mergePack(
      { words: WORDS, byRank: WORD_BY_RANK, scenes: SCENES, splits: splitsJson as Record<string, unknown>, charData: PACK_CHARS },
      pack,
    );
    addTheme({ id: PACK_THEME, label: pack.name, labelEn: pack.name, hue: 160 });
    if (res.added > 0) TIER_LIMITS.push(WORDS.length);
    PACK_STATUS.pack = {
      id: pack.id, name: pack.name, words: res.added,
      scenes: Object.values(pack.scenes).reduce((a, l) => a + l.length, 0),
    };
    PACK_STATUS.priority = res.priority;
    PACK_STATUS.known = res.known;
  } catch (e) {
    PACK_STATUS.error = e instanceof Error ? e.message : String(e);
  }
  return PACK_STATUS;
}
