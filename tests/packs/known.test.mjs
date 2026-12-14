import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildPack } from '../../scripts/packs/build-pack.mjs';
import { knownNoteIds } from '../../scripts/packs/from-anki.mjs';
import { mergePack, validatePack, packRank } from '../../src/data/packCore.ts';

const EX = 'docs/examples/pack-example';
const SIT = new Set(['office']);

test('anki: a note is known when one of its cards has graduated with an interval of at least N days', () => {
  const cards = [
    { note: 1, type: 2, interval: 30 }, { note: 1, type: 0, interval: 0 },
    { note: 2, type: 2, interval: 3 },
    { note: 3, type: 1, interval: 0 },
    { note: 4, type: 0, interval: 0 },
    { note: 5, type: 3, interval: 12 },
  ];
  assert.deepEqual([...knownNoteIds(cards, 7)].sort(), [1]);
  assert.deepEqual([...knownNoteIds(cards, 1)].sort(), [1, 2]);
});

test('builder: known.json resolves to built-in and pack words, unknown headwords are reported', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-'));
  fs.cpSync(EX, tmp, { recursive: true });
  fs.rmSync(path.join(tmp, 'dist'), { recursive: true, force: true });
  fs.writeFileSync(path.join(tmp, 'known.json'), JSON.stringify(['冰箱', '過期', '不存在詞', '冰箱']));
  const { pack, report } = buildPack(tmp);
  assert.deepEqual(pack.known, ['冰箱', '過期']);
  assert.deepEqual(report.knownUnresolved, ['不存在詞']);
  assert.equal(validatePack(pack, new Set(Object.keys(pack.scenes))).ok, true);
});

test('builder: no known.json means no known list', () => {
  const { pack } = buildPack(EX);
  assert.equal(pack.known, undefined);
});

const word = (hanzi, rank) => ({ rank, tier: 8, hanzi, pinyin: 'x', zhuyin: ['x'], pos: 'n.', fr: [], en: ['m'], theme: 'pack' });
const basePack = (over = {}) => ({
  format: 'richang-pack', version: 1, id: 'demo', name: 'Demo', builtAt: '2026-12-15',
  words: [word('冰箱', packRank('冰箱'))], focus: [], scenes: {}, hanzi: {}, ...over,
});
const targets = () => { const w = word('會議', 5); return { words: [w], byRank: new Map([[5, w]]), scenes: {}, splits: {}, charData: new Map() }; };

test('validatePack: known must be a list of text when present', () => {
  assert.equal(validatePack(basePack({ known: ['會議'] }), SIT).ok, true);
  assert.equal(validatePack(basePack({ known: [5] }), SIT).ok, false);
  assert.equal(validatePack(basePack({ known: 'x' }), SIT).ok, false);
});

test('mergePack: known headwords come back as ranks, unknown ones dropped', () => {
  const res = mergePack(targets(), basePack({ known: ['會議', '冰箱', '沒有'] }));
  assert.deepEqual(res.known, [5, packRank('冰箱')]);
  assert.deepEqual(mergePack(targets(), basePack()).known, []);
});
