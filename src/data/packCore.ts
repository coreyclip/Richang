// Content packs: pure logic shared by the app and the Node pack builder.
// Type-only imports, so `node --experimental-strip-types` can load this file directly.
import type { AppState, Word } from '../core/types';
import type { Scene } from '../game/types';

export const PACK_RANK_BASE = 10_000_000;
export const PACK_TIER = 8;
export const PACK_THEME = 'pack';
export const PACK_FORMAT = 'richang-pack';
export const MAX_PACK_WORD_LEN = 5;
const PACK_RANK_SPAN = 2_000_000_000;

/** Stable id for a pack word: FNV-1a 32-bit over the UTF-8 bytes, offset past every built-in rank. */
export function packRank(hanzi: string): number {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(hanzi)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return PACK_RANK_BASE + (h % PACK_RANK_SPAN);
}

export const isPackRank = (rank: number): boolean => rank >= PACK_RANK_BASE;

/** Rank used for difficulty: a pack word counts as a mid-frequency word. */
export const effectiveRank = (rank: number): number => (isPackRank(rank) ? 1000 : rank);

export interface PackV1 {
  format: 'richang-pack';
  version: 1;
  id: string;
  name: string;
  builtAt: string;
  words: Word[];
  focus: string[];
  /** Headwords the learner already knows (e.g. reviewed in Anki); offered as one "mark known" action. */
  known?: string[];
  scenes: Record<string, Scene[]>;
  splits?: Record<string, string[]>;
  hanzi: Record<string, unknown>;
}

export type PackCheck = { ok: true; pack: PackV1 } | { ok: false; error: string };

const isStrList = (x: unknown): x is string[] => Array.isArray(x) && x.every((v) => typeof v === 'string');
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

export function validatePack(raw: unknown, situations: Set<string>): PackCheck {
  const fail = (error: string): PackCheck => ({ ok: false, error });
  if (!isObj(raw)) return fail('not a JSON object');
  if (raw.format !== PACK_FORMAT) return fail(`format must be "${PACK_FORMAT}"`);
  if (raw.version !== 1) return fail(`unsupported version ${String(raw.version)}`);
  const id = raw.id;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) return fail('id must be lowercase letters, digits or "-"');
  if (typeof raw.name !== 'string' || !raw.name) return fail('name missing');
  if (!Array.isArray(raw.words)) return fail('words must be a list');
  for (const w of raw.words as unknown[]) {
    if (!isObj(w) || typeof w.hanzi !== 'string' || typeof w.pinyin !== 'string' || !Array.isArray(w.zhuyin) || typeof w.rank !== 'number')
      return fail('a word is missing hanzi, pinyin, zhuyin or rank');
    if ([...w.hanzi].length > MAX_PACK_WORD_LEN) return fail(`word ${w.hanzi} is longer than ${MAX_PACK_WORD_LEN} characters`);
    if (w.rank !== packRank(w.hanzi)) return fail(`word ${w.hanzi} has the wrong rank`);
    if (!isStrList(w.zhuyin) || !isStrList(w.en) || !w.en.length) return fail(`word ${w.hanzi}: zhuyin and en must be lists of text`);
    if (w.fr !== undefined && !isStrList(w.fr)) return fail(`word ${w.hanzi}: fr must be a list of text`);
    if (w.pos !== undefined && typeof w.pos !== 'string') return fail(`word ${w.hanzi}: pos must be text`);
    if (w.example !== undefined && (!isObj(w.example) || typeof w.example.zh !== 'string' || typeof w.example.pinyin !== 'string'))
      return fail(`word ${w.hanzi}: malformed example`);
  }
  if (!Array.isArray(raw.focus) || !(raw.focus as unknown[]).every((f) => typeof f === 'string')) return fail('focus must be a list of words');
  if (raw.known !== undefined && !isStrList(raw.known)) return fail('known must be a list of words');
  if (!isObj(raw.scenes)) return fail('scenes must be an object');
  for (const [sit, list] of Object.entries(raw.scenes)) {
    if (!situations.has(sit)) return fail(`unknown situation "${sit}"`);
    if (!Array.isArray(list)) return fail(`scenes.${sit} must be a list`);
    for (const s of list as unknown[]) {
      if (!isObj(s) || typeof s.id !== 'string' || !Array.isArray(s.lines) || !Array.isArray(s.keywords))
        return fail(`a scene in ${sit} is malformed`);
      if (!s.id.startsWith(`${id}:`)) return fail(`scene id ${s.id} must start with "${id}:"`);
      if (s.situation !== sit) return fail(`scene ${s.id} is filed under the wrong situation`);
      if (!s.lines.length || !(s.lines as unknown[]).every((l) => isObj(l) && (l.speaker === 'enemy' || l.speaker === 'player')
        && ['zh', 'pinyin', 'en', 'fr'].every((k) => typeof l[k] === 'string')))
        return fail(`scene ${s.id} has a malformed line`);
      if (!(s.keywords as unknown[]).every((k) => typeof k === 'number')) return fail(`scene ${s.id}: keywords must be ranks`);
    }
  }
  if (raw.splits !== undefined && (!isObj(raw.splits) || !Object.values(raw.splits).every(isStrList)))
    return fail('splits must map text to lists of text');
  if (!isObj(raw.hanzi)) return fail('hanzi must be an object');
  return { ok: true, pack: raw as unknown as PackV1 };
}

export interface MergeTargets {
  words: Word[];
  byRank: Map<number, Word>;
  scenes: Record<string, Scene[]>;
  splits: Record<string, unknown>;
  charData: Map<string, unknown>;
}

/** Merge a validated pack into the live tables, in place. Built-in words always win. */
export function mergePack(t: MergeTargets, pack: PackV1): { added: number; skipped: string[]; priority: number[]; known: number[] } {
  const builtinByHanzi = new Map<string, number>();
  for (const w of t.words) if (!builtinByHanzi.has(w.hanzi)) builtinByHanzi.set(w.hanzi, w.rank);
  const skipped: string[] = [];
  const priority: number[] = [];
  let added = 0;
  for (const raw of pack.words) {
    if (builtinByHanzi.has(raw.hanzi) || t.byRank.has(raw.rank)) { skipped.push(raw.hanzi); continue; }
    const w: Word = {
      ...raw,
      tier: PACK_TIER,
      theme: PACK_THEME,
      fr: raw.fr?.length ? raw.fr : (raw.en ?? []),
    };
    t.words.push(w);
    t.byRank.set(w.rank, w);
    builtinByHanzi.set(w.hanzi, w.rank);
    priority.push(w.rank);
    added++;
  }
  for (const f of pack.focus) {
    const r = builtinByHanzi.get(f);
    if (r !== undefined && !priority.includes(r)) priority.push(r);
  }
  const known: number[] = [];
  for (const h of pack.known ?? []) {
    const r = builtinByHanzi.get(h);
    if (r !== undefined && !known.includes(r)) known.push(r);
  }
  for (const [sit, list] of Object.entries(pack.scenes)) {
    (t.scenes[sit] ??= []).push(...list);
  }
  // A pack split is the fix for a bad cut, so it overrides a built-in split (same rule as the builder).
  for (const [k, v] of Object.entries(pack.splits ?? {})) t.splits[k] = v;
  for (const [ch, d] of Object.entries(pack.hanzi)) if (!t.charData.has(ch)) t.charData.set(ch, d);
  return { added, skipped, priority, known };
}

/** Separate saved ranks the app knows now from ranks held for a pack that is not installed. */
export function splitKnown(unlocked: number[], known: (r: number) => boolean): { known: number[]; held: number[] } {
  const k: number[] = [];
  const held: number[] = [];
  for (const r of unlocked) (known(r) ? k : held).push(r);
  return { known: k, held };
}

/** Put held ranks back when saving, keeping the order of `unlocked`. */
export function withHeld(unlocked: number[], held: number[]): number[] {
  const seen = new Set(unlocked);
  return [...unlocked, ...held.filter((r) => !seen.has(r))];
}

/** Move priority ranks to the front, in priority order; the rest keep their order. */
export function priorityOrder(ordered: Word[], priority: number[]): Word[] {
  if (!priority.length) return ordered;
  const pos = new Map(priority.map((r, i) => [r, i]));
  const first = ordered.filter((w) => pos.has(w.rank)).sort((a, b) => pos.get(a.rank)! - pos.get(b.rank)!);
  return [...first, ...ordered.filter((w) => !pos.has(w.rank))];
}

interface StaleEncounter { hand: number[]; pile: number[]; lines: { segments: { rank: number | null }[]; filled?: (number | null)[] }[] }
const arr = <T>(x: T[] | undefined): T[] => (Array.isArray(x) ? x : []);
const encounterKnown = (e: StaleEncounter, known: (r: number) => boolean): boolean =>
  [...arr(e.hand), ...arr(e.pile)].every(known)
  && arr(e.lines).every((l) => arr(l?.segments).every((s) => s?.rank == null || known(s.rank)) && arr(l?.filled).every((r) => r == null || known(r)));

/** Drop saved encounters and rewards that reference a word the app no longer knows (its pack was removed). */
export function dropStale<S extends AppState>(state: S, known: (r: number) => boolean): S {
  let out = state;
  const run = state.run;
  if (run) {
    let r = run;
    if (r.encounter && !encounterKnown(r.encounter, known)) r = { ...r, encounter: null, ...(r.phase === 'battle' ? { phase: 'map' as const } : {}) };
    if (r.reward && !arr(r.reward.choices).every(known)) r = { ...r, reward: null, ...(r.phase === 'reward' ? { phase: 'map' as const } : {}) };
    if (r !== run) out = { ...out, run: r };
  }
  if (state.drill?.encounter && !encounterKnown(state.drill.encounter, known)) out = { ...out, drill: null };
  return out;
}

/** Ranks held for a removed pack: hidden in play, written back on save, forgotten on reset. */
export function createHoldStore() {
  let held: number[] = [];
  return {
    adopt(unlocked: number[], known: (r: number) => boolean): number[] {
      const s = splitKnown(unlocked, known);
      held = s.held;
      return s.known;
    },
    forDisk: (unlocked: number[]): number[] => (held.length ? withHeld(unlocked, held) : unlocked),
    clear(): void { held = []; },
  };
}

/** Resolve with `fallback` if `p` rejects or takes longer than `ms`. */
export function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    p.then((v) => { clearTimeout(timer); resolve(v); }, () => { clearTimeout(timer); resolve(fallback); });
  });
}
