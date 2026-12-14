// Pull pack words from a local Anki through AnkiConnect (http://localhost:8765 only).
//   npm run pack:anki -- --deck "中文::Class" --out packs/mine/words.json
//     [--fields hanzi=Hanzi,meaning=Meaning,pron=Pronunciation,example=Example,exampleEn=ExampleEN] [--known-days 7]
// Writes words.json in the pack source format (see docs/content-packs.md). Notes it cannot use are listed on stderr.
// Also writes known.json next to it: headwords of notes with a card reviewed in Anki at an interval of --known-days or more.
import fs from 'node:fs';
import path from 'node:path';
import { parseNestedRuby, parsePronunciation, stripTags } from './ruby.mjs';
import { splitSyllables } from '../lib/pinyin.mjs';

const ANKI = 'http://localhost:8765';
const DEFAULT_FIELDS = { hanzi: 'Hanzi', meaning: 'Meaning', pron: 'Pronunciation', example: 'Example', exampleEn: 'ExampleEN' };
const isHan = (c) => /\p{Script=Han}/u.test(c);
const clean = (s) => stripTags(String(s ?? '')).replace(/&nbsp;/g, ' ').trim();

async function anki(action, params = {}) {
  const res = await fetch(ANKI, { method: 'POST', body: JSON.stringify({ action, version: 6, params }) });
  const body = await res.json();
  if (body.error) throw new Error(`AnkiConnect ${action}: ${body.error}`);
  return body.result;
}

/** One Anki note -> a pack source word, or a reason it was skipped. */
export function noteToWord(note, fields = DEFAULT_FIELDS) {
  const f = (k) => note.fields?.[fields[k]]?.value ?? '';
  const hanzi = clean(f('hanzi'));
  if (!hanzi || ![...hanzi].every(isHan)) return { skip: `"${hanzi}": headword is not plain Han characters` };
  const pron = parsePronunciation(f('pron'));
  if (!pron) return { skip: `${hanzi}: pronunciation not in "pinyin / zhuyin" form` };
  const syl = splitSyllables(pron.pinyin);
  if (!syl) return { skip: `${hanzi}: cannot split pinyin "${pron.pinyin}"` };
  const en = clean(f('meaning')).split(';').map((s) => s.trim()).filter(Boolean);
  if (!en.length) return { skip: `${hanzi}: no meaning` };
  const word = { hanzi, pinyin: syl.join(' '), zhuyin: pron.zhuyin, en };
  const ex = parseNestedRuby(f('example'));
  const exEn = clean(f('exampleEn'));
  if (ex && exEn) word.example = { zh: ex.zh, pinyin: ex.pinyin, en: exEn };
  return { word, exampleMissing: !word.example };
}

/** Note ids with at least one graduated review card (Anki type 2) at an interval of minDays or more. */
export function knownNoteIds(cards, minDays) {
  const out = new Set();
  for (const c of cards) if (c.type === 2 && c.interval >= minDays) out.add(c.note);
  return out;
}

function parseArgs(argv) {
  const out = { fields: { ...DEFAULT_FIELDS }, knownDays: 7 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--deck') out.deck = argv[++i];
    else if (argv[i] === '--out') out.out = argv[++i];
    else if (argv[i] === '--known-days') out.knownDays = Number(argv[++i]);
    else if (argv[i] === '--fields') for (const kv of argv[++i].split(',')) { const [k, v] = kv.split('='); out.fields[k] = v; }
  }
  return out;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.deck || !args.out) { console.error('Usage: npm run pack:anki -- --deck "<deck>" --out <dir>/words.json'); process.exit(2); }
  try {
    const ids = await anki('findNotes', { query: `"deck:${args.deck}"` });
    const notes = ids.length ? await anki('notesInfo', { notes: ids }) : [];
    const cardIds = await anki('findCards', { query: `"deck:${args.deck}"` });
    const knownIds = knownNoteIds(cardIds.length ? await anki('cardsInfo', { cards: cardIds }) : [], args.knownDays);
    const known = [...new Set(notes.filter((n) => knownIds.has(n.noteId)).map((n) => clean(n.fields?.[args.fields.hanzi]?.value)).filter((h) => h && [...h].every(isHan)))];
    const words = []; const seen = new Set(); const skipped = []; let noExample = 0;
    for (const n of notes) {
      const r = noteToWord(n, args.fields);
      if (r.skip) { skipped.push(r.skip); continue; }
      if (seen.has(r.word.hanzi)) continue;
      seen.add(r.word.hanzi);
      words.push(r.word);
      if (r.exampleMissing) noExample++;
    }
    fs.mkdirSync(path.dirname(args.out), { recursive: true });
    fs.writeFileSync(args.out, JSON.stringify(words, null, 1));
    const knownOut = path.join(path.dirname(args.out), 'known.json');
    fs.writeFileSync(knownOut, JSON.stringify(known, null, 1));
    console.log(`${notes.length} notes -> ${words.length} words (${noExample} without a usable example) -> ${args.out}`);
    console.log(`${known.length} reviewed at ${args.knownDays}+ days -> ${knownOut}`);
    if (skipped.length) console.error(`Skipped ${skipped.length}:\n  ${skipped.join('\n  ')}`);
  } catch (e) {
    console.error(`${e.message ?? e}\nIs Anki running with AnkiConnect?`);
    process.exit(1);
  }
}
