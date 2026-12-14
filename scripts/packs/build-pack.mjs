// Build a content pack from a source folder (pack.json, words.json, focus.json, scenes/*.json).
//   npm run pack:build -- <dir>        writes <dir>/dist/<id>.richang-pack.json and prints a report
// Runs under `node --experimental-strip-types` because it imports the app's pack core directly.
import fs from 'node:fs';
import path from 'node:path';
import { packRank, validatePack, effectiveRank, MAX_PACK_WORD_LEN } from '../../src/data/packCore.ts';
import { checkScenes, complexity, levelCuts, levelOf } from '../lib/scene-check.mjs';
import { buildSplits, segmentRanks, SPLITS } from '../lib/segment.mjs';
import { splitSyllables } from '../lib/pinyin.mjs';

const isHan = (c) => /\p{Script=Han}/u.test(c);
const readJson = (f, fallback) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : fallback);

export const loadSituations = () =>
  new Set([...fs.readFileSync('src/game/situations.ts', 'utf8').matchAll(/\{ id: ['"]([a-z-]+)['"]/g)].map((m) => m[1]));
export const loadBaseWords = () => readJson('src/data/generated/words.json', []);

export function buildPack(dir, { baseWords = loadBaseWords(), situations = loadSituations(), builtinScenes = readJson('src/data/generated/scenes.json', {}) } = {}) {
  const meta = readJson(path.join(dir, 'pack.json'), null);
  if (!meta?.id || !meta?.name) throw new Error(`${dir}/pack.json needs "id" and "name"`);
  const srcWords = readJson(path.join(dir, 'words.json'), []);
  const focus = [...readJson(path.join(dir, 'focus.json'), [])];
  const report = { skippedBuiltin: [], rejected: [], resegmented: [], lostKeywords: [], levelChanges: [], missingStrokes: [], knownUnresolved: [] };

  const baseDict = new Map(baseWords.map((w) => [w.hanzi, w.rank]));
  const words = [];
  const byRank = new Map();
  for (const w of srcWords) {
    const han = [...(w.hanzi ?? '')];
    if (baseDict.has(w.hanzi)) { report.skippedBuiltin.push(w.hanzi); if (!focus.includes(w.hanzi)) focus.push(w.hanzi); continue; }
    const syl = splitSyllables(String(w.pinyin ?? ''));
    let why = '';
    if (!han.length || !han.every(isHan)) why = 'not all Han characters';
    else if (han.length > MAX_PACK_WORD_LEN) why = `longer than ${MAX_PACK_WORD_LEN} characters`;
    else if (!syl || syl.length !== han.length) why = `pinyin "${w.pinyin}" has ${syl ? syl.length : '?'} syllables for ${han.length} characters`;
    else if (!Array.isArray(w.zhuyin) || w.zhuyin.length !== han.length) why = `zhuyin needs ${han.length} entries`;
    else if (!Array.isArray(w.en) || !w.en.length) why = 'no English meaning';
    if (why) { report.rejected.push(`${w.hanzi}: ${why}`); continue; }
    const rank = packRank(w.hanzi);
    if (byRank.has(rank)) throw new Error(`rank collision between ${byRank.get(rank)} and ${w.hanzi}; rename one`);
    byRank.set(rank, w.hanzi);
    words.push({
      rank, tier: 8, hanzi: w.hanzi, pinyin: w.pinyin, zhuyin: w.zhuyin, pos: w.pos ?? '',
      fr: w.fr?.length ? w.fr : w.en, en: w.en, theme: 'pack',
      ...(w.example ? { example: { ...w.example, fr: w.example.fr ?? w.example.en } } : {}),
    });
  }

  const dict = new Map(baseDict);
  for (const w of words) dict.set(w.hanzi, w.rank);
  // Words already known (from Anki): kept as headwords, resolved against built-in and pack words.
  const knownSrc = readJson(path.join(dir, 'known.json'), null);
  const known = [];
  if (knownSrc) for (const h of new Set(knownSrc)) (dict.has(h) ? known : report.knownUnresolved).push(h);
  const packSplits = meta.splits ?? {};
  const splits = buildSplits({ ...readJson('src/data/segment-splits.json', {}), ...packSplits });

  // Scenes: same checks as check-scenes, against the merged dictionary. Ids get the pack prefix.
  const takenIds = new Map();
  for (const list of Object.values(builtinScenes)) for (const s of list) takenIds.set(s.id, 'built-in');
  const sceneDir = path.join(dir, 'scenes');
  const files = fs.existsSync(sceneDir)
    ? fs.readdirSync(sceneDir).filter((f) => f.endsWith('.json')).sort().map((f) => {
      const data = JSON.parse(fs.readFileSync(path.join(sceneDir, f), 'utf8'));
      for (const s of data.scenes ?? []) if (typeof s.id === 'string') s.id = `${meta.id}:${s.id}`;
      return { name: f, data };
    })
    : [];
  const checked = checkScenes({ files, dict, takenIds, situations, splits });
  if (checked.errors.length) throw new Error(`scene errors:\n${checked.log.join('\n')}`);
  const scenes = {};
  for (const { situation, scene } of checked.scenes) (scenes[situation] ??= []).push({ ...scene, situation });

  // Stroke data for characters the app does not already ship.
  const index = readJson('src/data/generated/hanzi-index.json', {});
  const hanzi = {};
  for (const w of words) for (const ch of w.hanzi) {
    if (ch in index || ch in hanzi) continue;
    const f = path.join('node_modules/hanzi-writer-data', `${ch}.json`);
    if (!fs.existsSync(f)) { report.missingStrokes.push(ch); continue; }
    hanzi[ch] = JSON.parse(fs.readFileSync(f, 'utf8'));
  }
  if (report.missingStrokes.length) throw new Error(`no stroke data for: ${report.missingStrokes.join(' ')}`);

  // Re-segmentation report over built-in scenes.
  const base = []; const merged = [];
  for (const [sit, list] of Object.entries(builtinScenes)) for (const s of list) {
    for (const l of s.lines) {
      const a = segmentRanks(l.zh, baseDict, SPLITS).ranks.join(',');
      const b = segmentRanks(l.zh, dict, splits).ranks.join(',');
      if (a !== b) report.resegmented.push(`${sit}/${s.id}: ${l.zh}`);
    }
    const present = new Set(s.lines.flatMap((l) => segmentRanks(l.zh, dict, splits).ranks));
    const lost = s.keywords.filter((k) => !present.has(k));
    if (lost.length) report.lostKeywords.push(`${sit}/${s.id}: ${lost.join(' ')}`);
    base.push({ tag: `${sit}/${s.id}`, c: complexity(s.lines, baseDict).c });
    merged.push(complexity(s.lines, dict, { splits, rankOf: effectiveRank }).c);
  }
  const cuts = levelCuts(base.map((x) => x.c));
  base.forEach((x, i) => {
    const before = levelOf(x.c, cuts); const after = levelOf(merged[i], cuts);
    if (before !== after) report.levelChanges.push(`${x.tag}: ${before} -> ${after}`);
  });

  const pack = {
    format: 'richang-pack', version: 1, id: meta.id, name: meta.name, builtAt: new Date().toISOString(),
    words, focus, ...(knownSrc ? { known } : {}), scenes, ...(Object.keys(packSplits).length ? { splits: packSplits } : {}), hanzi,
  };
  const v = validatePack(pack, situations);
  if (!v.ok) throw new Error(`built pack is invalid: ${v.error}`);
  return { pack, report };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const dir = process.argv[2];
  if (!dir) { console.error('Usage: npm run pack:build -- <pack folder>'); process.exit(2); }
  try {
    const { pack, report } = buildPack(dir);
    const out = path.join(dir, 'dist', `${pack.id}.richang-pack.json`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(pack));
    const n = Object.values(pack.scenes).reduce((a, l) => a + l.length, 0);
    console.log(`${pack.name}: ${pack.words.length} words, ${pack.focus.length} focus, ${n} scenes, ${Object.keys(pack.hanzi).length} new characters`);
    for (const [k, list] of Object.entries(report)) if (list.length) console.log(`\n${k} (${list.length}):\n  ${list.slice(0, 30).join('\n  ')}${list.length > 30 ? '\n  ...' : ''}`);
    console.log(`\nWrote ${out}`);
  } catch (e) {
    console.error(String(e.message ?? e));
    process.exit(1);
  }
}
