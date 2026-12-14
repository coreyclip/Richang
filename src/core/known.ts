import type { AppState, Skill, SkillState, WordProgress } from './types';

const DAY = 86_400_000;
const ALL_SKILLS: readonly Skill[] = ['read', 'listen', 'write', 'speak'];
/** First review of a word marked known lands between these many days out. */
export const KNOWN_MIN_DAYS = 7;
export const KNOWN_MAX_DAYS = 28;

/** Deterministic spread per word and skill, so bulk marks don't all come due on one day. */
function spreadDays(rank: number, i: number): number {
  let h = (rank * 2654435761 + i * 40503) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  return KNOWN_MIN_DAYS + (h % (KNOWN_MAX_DAYS - KNOWN_MIN_DAYS + 1));
}

function knownProgress(rank: number, now: number): WordProgress {
  const skills = {} as Record<Skill, SkillState>;
  ALL_SKILLS.forEach((k, i) => {
    const interval = spreadDays(rank, i);
    skills[k] = { reps: 2, interval, ease: 2.5, due: now + interval * DAY, lapses: 0, last: now };
  });
  return { intro: now, skills, known: now };
}

/** Adds words the learner already knows to the deck, scheduled weeks out. Deck words are left as they are. */
export function markKnown(state: AppState, ranks: readonly number[], now: number): AppState {
  const deck = new Set(state.unlocked);
  const add: number[] = [];
  for (const r of ranks) if (!deck.has(r)) { deck.add(r); add.push(r); }
  if (!add.length) return state;
  const progress = { ...state.progress };
  for (const r of add) progress[r] = knownProgress(r, now);
  return { ...state, progress, unlocked: [...state.unlocked, ...add] };
}

/** A word can be taken back out while it was marked known and has not been practised since. */
export function canUnmark(state: AppState, rank: number): boolean {
  const p = state.progress[rank];
  if (!p || p.known === undefined || !state.unlocked.includes(rank)) return false;
  return Object.values(p.skills).every((s) => (s?.last ?? 0) <= (p.known as number));
}

export function unmarkKnown(state: AppState, rank: number): AppState {
  if (!canUnmark(state, rank)) return state;
  const progress = { ...state.progress };
  delete progress[rank];
  return { ...state, progress, unlocked: state.unlocked.filter((r) => r !== rank) };
}
