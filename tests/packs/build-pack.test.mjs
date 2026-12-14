import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildPack, loadSituations } from '../../scripts/packs/build-pack.mjs';
import { validatePack } from '../../src/data/packCore.ts';

const EX = 'docs/examples/pack-example';

test('example pack builds and validates', () => {
  const { pack } = buildPack(EX);
  assert.equal(validatePack(pack, loadSituations()).ok, true);
  assert.equal(pack.words.length, 3);
  assert.ok(pack.words.every((w) => w.rank >= 10_000_000));
  assert.ok(pack.scenes.office[0].id.startsWith('example:'));
  assert.ok('材' in pack.hanzi);
  assert.deepEqual(pack.focus, ['會議']);
});

test('built-in duplicates go to focus, long words are rejected', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-'));
  fs.cpSync(EX, tmp, { recursive: true });
  const words = JSON.parse(fs.readFileSync(path.join(tmp, 'words.json'), 'utf8'));
  words.push({ hanzi: '冰箱', pinyin: 'bīng xiāng', zhuyin: ['ㄅㄧㄥ', 'ㄒㄧㄤ'], en: ['fridge'] });
  words.push({ hanzi: '一二三四五六', pinyin: 'yī èr sān sì wǔ liù', zhuyin: ['a', 'b', 'c', 'd', 'e', 'f'], en: ['x'] });
  fs.writeFileSync(path.join(tmp, 'words.json'), JSON.stringify(words));
  const { pack, report } = buildPack(tmp);
  assert.ok(report.skippedBuiltin.includes('冰箱'));
  assert.ok(pack.focus.includes('冰箱'));
  assert.ok(report.rejected.some((r) => r.startsWith('一二三四五六')));
  assert.equal(pack.words.length, 3);
});
