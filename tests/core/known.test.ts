import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markKnown, unmarkKnown, canUnmark, KNOWN_MIN_DAYS, KNOWN_MAX_DAYS } from '../../src/core/known.ts';
import { emptyState, type AppState } from '../../src/core/types.ts';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 15, 9);
const base = (): AppState => emptyState();

test('markKnown adds words to the deck with all skills scheduled weeks out', () => {
  const s = markKnown(base(), [1, 2, 3], NOW);
  assert.deepEqual(s.unlocked, [1, 2, 3]);
  for (const r of [1, 2, 3]) {
    const p = s.progress[r];
    assert.equal(p.known, NOW);
    for (const k of ['read', 'listen', 'write', 'speak'] as const) {
      const sk = p.skills[k];
      assert.equal(sk.reps, 2);
      assert.ok(sk.interval >= KNOWN_MIN_DAYS && sk.interval <= KNOWN_MAX_DAYS, `interval ${sk.interval}`);
      assert.equal(sk.due, NOW + sk.interval * DAY);
      assert.equal(sk.last, NOW);
    }
  }
});

test('markKnown spreads due dates instead of bunching them', () => {
  const ranks = Array.from({ length: 300 }, (_, i) => i + 1);
  const s = markKnown(base(), ranks, NOW);
  const days = new Set(ranks.map((r) => s.progress[r].skills.read.interval));
  assert.ok(days.size >= 15, `only ${days.size} distinct intervals`);
  const perDay = new Map<number, number>();
  for (const r of ranks) for (const k of ['read', 'listen', 'write', 'speak'] as const) {
    const d = s.progress[r].skills[k].interval; perDay.set(d, (perDay.get(d) ?? 0) + 1);
  }
  assert.ok(Math.max(...perDay.values()) <= 120, 'one day carries too many reviews');
});

test('markKnown leaves words already in the deck untouched and keeps deck order', () => {
  let s = markKnown(base(), [5], NOW);
  const before = s.progress[5];
  s = markKnown(s, [5, 6], NOW + DAY);
  assert.equal(s.progress[5], before);
  assert.deepEqual(s.unlocked, [5, 6]);
});

test('markKnown does not count toward the day new-word limit', () => {
  const s = markKnown(base(), [1, 2], NOW);
  assert.deepEqual(s.days, {});
});

test('markKnown ignores duplicates in the input', () => {
  const s = markKnown(base(), [7, 7], NOW);
  assert.deepEqual(s.unlocked, [7]);
});

test('unmarkKnown removes an untouched known word', () => {
  let s = markKnown(base(), [1, 2], NOW);
  assert.equal(canUnmark(s, 1), true);
  s = unmarkKnown(s, 1);
  assert.deepEqual(s.unlocked, [2]);
  assert.equal(s.progress[1], undefined);
});

test('unmarkKnown refuses once the word has been practised', () => {
  let s = markKnown(base(), [1], NOW);
  const p = s.progress[1];
  s = { ...s, progress: { ...s.progress, 1: { ...p, skills: { ...p.skills, read: { ...p.skills.read, last: NOW + DAY } } } } };
  assert.equal(canUnmark(s, 1), false);
  assert.equal(unmarkKnown(s, 1), s);
});

test('unmarkKnown refuses words that were traced, not marked', () => {
  const s: AppState = { ...base(), unlocked: [9], progress: { 9: { intro: NOW, skills: markKnown(base(), [9], NOW).progress[9].skills } } };
  assert.equal(canUnmark(s, 9), false);
  assert.equal(unmarkKnown(s, 9), s);
});
