import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkScenes, complexity, levelCuts } from '../../scripts/lib/scene-check.mjs';

const dict = new Map([['你好', 1], ['今天', 2], ['後來', 3], ['我們', 4]]);
const L = (speaker, zh, pinyin) => ({ speaker, zh, pinyin, en: 'e', fr: 'f' });
const ok = [L('enemy', '你好。', 'nǐ hǎo'), L('player', '你好。', 'nǐ hǎo'), L('enemy', '今天好。', 'jīn tiān hǎo'), L('player', '我們好。', 'wǒ men hǎo')];
const run = (lines, keywords = ['你好']) => checkScenes({
  files: [{ name: 'office__t.json', data: { situation: 'office', scenes: [{ id: 't1', lines, keywords }] } }],
  dict, takenIds: new Map(), situations: new Set(['office']),
});

test('a valid scene passes and keywords come back as ranks', () => {
  const r = run(ok, ['你好', '今天']);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.scenes[0].scene.keywords, [1, 2]);
  assert.equal(r.scenes[0].situation, 'office');
});

test('a line with no list word fails', () => {
  const r = run([...ok.slice(0, 3), L('player', '山水。', 'shān shuǐ')]);
  assert.ok(r.errors.some((e) => e.includes('aucun mot de la liste')));
});

test('pinyin syllable count must match', () => {
  const r = run([...ok.slice(0, 3), L('player', '我們很好。', 'wǒ men hǎo')]);
  assert.ok(r.errors.some((e) => e.includes('pinyin 3 syllabes pour 4')));
});

test('simplified characters fail, traditional pass', () => {
  assert.ok(!run([...ok.slice(0, 3), L('player', '後來好。', 'hòu lái hǎo')]).errors.some((e) => e.includes('simplifie')));
  assert.ok(run([...ok.slice(0, 3), L('player', '后来好。', 'hòu lái hǎo')]).errors.some((e) => e.includes('simplifie')));
});

test('complexity and levelCuts', () => {
  assert.ok(complexity(ok, dict).c > 0);
  assert.equal(levelCuts([1, 2, 3, 4, 5]).length, 4);
});
