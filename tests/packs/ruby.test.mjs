import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNestedRuby, parsePronunciation } from '../../scripts/packs/ruby.mjs';

test('nested ruby gives characters and pinyin, punctuation kept', () => {
  const html = '<ruby><ruby>冰<rt>ㄅㄧㄥ</rt></ruby><rt>bīng</rt></ruby><ruby><ruby>箱<rt>ㄒㄧㄤ</rt></ruby><rt>xiāng</rt></ruby>。';
  assert.deepEqual(parseNestedRuby(html), { zh: '冰箱。', pinyin: 'bīng xiāng。' });
});

test('plain text without ruby gives null', () => {
  assert.equal(parseNestedRuby('冰箱很大。'), null);
});

test('pronunciation field splits into pinyin and zhuyin', () => {
  assert.deepEqual(parsePronunciation('tāmen / ㄊㄚ ˙ㄇㄣ'), { pinyin: 'tāmen', zhuyin: ['ㄊㄚ', '˙ㄇㄣ'] });
  assert.equal(parsePronunciation('no slash here'), null);
});
