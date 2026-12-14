import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  packRank, validatePack, mergePack, splitKnown, withHeld, priorityOrder, effectiveRank,
  type MergeTargets, type PackV1,
} from '../../src/data/packCore.ts';

const word = (hanzi: string, rank: number) => ({
  rank, tier: 8, hanzi, pinyin: 'x', zhuyin: ['x'], pos: 'n.', fr: [], en: ['m'], theme: 'pack',
});
const scene = (id: string, situation = 'office') => ({ id, situation, lines: [{ speaker: 'enemy', zh: '冰箱', pinyin: 'bīng xiāng', en: 'e', fr: 'f' }], keywords: [] });
const pack = (over: Partial<PackV1> = {}): PackV1 => ({
  format: 'richang-pack', version: 1, id: 'demo', name: 'Demo', builtAt: '2026-12-14',
  words: [word('冰箱', packRank('冰箱'))], focus: [], scenes: { office: [scene('demo:1')] }, hanzi: { 冰: {} },
  ...over,
} as PackV1);
const targets = (): MergeTargets => {
  const w = word('會議', 5);
  return { words: [w], byRank: new Map([[5, w]]), scenes: { office: [scene('o1')] }, splits: {}, charData: new Map() };
};
const SIT = new Set(['office']);

test('packRank is deterministic and in range', () => {
  const r = packRank('冰箱');
  assert.equal(r, packRank('冰箱'));
  assert.ok(r >= 10_000_000 && r < 2_010_000_000);
  assert.notEqual(r, packRank('過期'));
});

test('validatePack rejects wrong format', () => {
  assert.equal(validatePack({ format: 'x' }, SIT).ok, false);
  assert.equal(validatePack({ ...pack(), version: 2 }, SIT).ok, false);
  const bad = validatePack(pack({ scenes: { nowhere: [scene('demo:1', 'nowhere')] } }), SIT);
  assert.equal(bad.ok, false);
  assert.match((bad as { error: string }).error, /nowhere/);
  assert.equal(validatePack(pack({ scenes: { office: [scene('other:1')] } }), SIT).ok, false);
  assert.equal(validatePack(pack(), SIT).ok, true);
});

test('mergePack skips built-in duplicates', () => {
  const t = targets();
  const res = mergePack(t, pack({ words: [word('會議', packRank('會議')), word('冰箱', packRank('冰箱'))] }));
  assert.deepEqual(res.skipped, ['會議']);
  assert.equal(res.added, 1);
  assert.equal(t.byRank.get(packRank('冰箱'))?.hanzi, '冰箱');
  assert.equal(t.words.filter((w) => w.hanzi === '會議').length, 1);
});

test('mergePack priority order', () => {
  const t = targets();
  const res = mergePack(t, pack({ words: [word('甲乙', packRank('甲乙')), word('丙丁', packRank('丙丁'))], focus: ['會議'] }));
  assert.deepEqual(res.priority, [packRank('甲乙'), packRank('丙丁'), 5]);
});

test('mergePack appends scenes and char data', () => {
  const t = targets();
  mergePack(t, pack());
  assert.equal(t.scenes.office.length, 2);
  assert.ok(t.charData.has('冰'));
  assert.deepEqual(t.byRank.get(packRank('冰箱'))?.fr, ['m']);
});

test('splitKnown/withHeld round-trip', () => {
  assert.deepEqual(splitKnown([1, 99, 2], (r) => r < 50), { known: [1, 2], held: [99] });
  assert.deepEqual(withHeld([1, 2], [99]), [1, 2, 99]);
  assert.deepEqual(withHeld([1, 99], [99]), [1, 99]);
});

test('priorityOrder', () => {
  const ws = [1, 2, 3, 4].map((r) => word(String(r), r));
  assert.deepEqual(priorityOrder(ws, [3, 1]).map((w) => w.rank), [3, 1, 2, 4]);
});

test('effectiveRank', () => {
  assert.equal(effectiveRank(12), 12);
  assert.equal(effectiveRank(packRank('x')), 1000);
});

import { dropStale } from '../../src/data/packCore.ts';

const enc = (hand: number[], segRank: number | null = 1) => ({
  nodeId: 'n', type: 'normal', situation: 'office', index: 0, hand, pile: [2], replaysLeft: 2, correct: 0, wrong: 0,
  lines: [{ speaker: 'enemy', segments: [{ text: '你好', rank: segRank }], blanks: [], filled: [], results: [] }],
});
const state = (over: Record<string, unknown> = {}) => ({
  unlocked: [1, 2], drill: null,
  run: { phase: 'battle', encounter: enc([1, 2]), reward: null },
  ...over,
}) as never;
const known = (r: number) => r < 50;

test('dropStale clears encounter with unknown hand rank', () => {
  const s = dropStale(state({ run: { phase: 'battle', encounter: enc([1, 99]), reward: null } }), known) as any;
  assert.equal(s.run.encounter, null);
  assert.equal(s.run.phase, 'map');
});

test('dropStale keeps valid state untouched', () => {
  const s = state({ drill: { situation: 'office', encounter: enc([1]), status: 'battle' } });
  assert.deepEqual(dropStale(s, known), s);
});

test('drill with unknown segment rank is dropped', () => {
  const s = dropStale(state({ drill: { situation: 'office', encounter: enc([1], 99), status: 'battle' } }), known) as any;
  assert.equal(s.drill, null);
});

test('reward with unknown choice is dropped', () => {
  const s = dropStale(state({ run: { phase: 'reward', encounter: null, reward: { choices: [1, 99] } } }), known) as any;
  assert.equal(s.run.reward, null);
});

import { createHoldStore, withTimeout } from '../../src/data/packCore.ts';

test('final: validatePack checks line, word and split shapes', () => {
  const badLine = pack({ scenes: { office: [{ ...scene('demo:1'), lines: [{ speaker: 'enemy', zh: 5, pinyin: 'x', en: 'e', fr: 'f' }] }] } as never });
  assert.equal(validatePack(badLine, SIT).ok, false);
  const badKw = pack({ scenes: { office: [{ ...scene('demo:1'), keywords: ['x'] }] } as never });
  assert.equal(validatePack(badKw, SIT).ok, false);
  const badZhuyin = pack({ words: [{ ...word('冰箱', packRank('冰箱')), zhuyin: [1, 2] }] as never });
  assert.equal(validatePack(badZhuyin, SIT).ok, false);
  const badSplit = pack({ splits: { 最好看: '最' } as never });
  assert.equal(validatePack(badSplit, SIT).ok, false);
  const badEn = pack({ words: [{ ...word('冰箱', packRank('冰箱')), en: 'fridge' }] as never });
  assert.equal(validatePack(badEn, SIT).ok, false);
});

test('final: pack splits override built-in splits at runtime', () => {
  const t = targets();
  t.splits['最好看'] = ['最好', '看'];
  mergePack(t, pack({ splits: { 最好看: ['最', '好看'] } }));
  assert.deepEqual(t.splits['最好看'], ['最', '好看']);
});

test('final: hold store forgets held ranks after clear (reset)', () => {
  const h = createHoldStore();
  assert.deepEqual(h.adopt([1, 99], (r) => r < 50), [1]);
  assert.deepEqual(h.forDisk([1]), [1, 99]);
  h.clear();
  assert.deepEqual(h.forDisk([]), []);
});

test('final: withTimeout falls back when the promise never settles', async () => {
  assert.equal(await withTimeout(new Promise(() => {}), 20, 'fallback'), 'fallback');
  assert.equal(await withTimeout(Promise.resolve('v'), 1000, 'fallback'), 'v');
  assert.equal(await withTimeout(Promise.reject(new Error('x')), 1000, 'fallback'), 'fallback');
});

test('final: dropStale tolerates legacy shapes', () => {
  const s = state({ run: { phase: 'reward', encounter: { lines: [] }, reward: {} } });
  assert.doesNotThrow(() => dropStale(s, known));
});
