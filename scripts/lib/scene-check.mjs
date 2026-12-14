// Scene checks shared by scripts/check-scenes.mjs and the content-pack builder (scripts/packs/build-pack.mjs).
// Message strings are the ones check-scenes has always printed.
import { findSimplified } from './master.mjs';
import { splitSyllables } from './pinyin.mjs';
import { segmentRanks, SPLITS } from './segment.mjs';
import { hasLatinPunct } from './punct.mjs';

const isHan = (c) => /\p{Script=Han}/u.test(c);

/** Complexity (same formula as sceneLevel in src/game/run.ts). `rankOf` maps a rank to the rank used for rarity. */
export function complexity(lines, dict, { splits = SPLITS, rankOf = (r) => r } = {}) {
  let han = 0; let unknown = 0; const ranks = [];
  for (const l of lines) {
    han += [...l.zh].filter(isHan).length;
    const s = segmentRanks(l.zh, dict, splits);
    ranks.push(...s.ranks.map(rankOf)); unknown += s.unknown;
  }
  ranks.sort((a, b) => a - b);
  const r80 = ranks.length ? ranks[Math.floor(0.8 * (ranks.length - 1))] : 1;
  return { c: han / Math.max(1, lines.length) / 8 + Math.log2(1 + r80) / 11 + (unknown / Math.max(1, han)) * 0.8, avg: han / Math.max(1, lines.length), r80 };
}

/** Level cut-offs (quintiles) from a list of complexity values. */
export function levelCuts(values) {
  const v = [...values].sort((a, b) => a - b);
  return [1, 2, 3, 4].map((k) => v[Math.floor((k * v.length) / 5)] ?? Infinity);
}
export const levelOf = (c, cuts) => 1 + cuts.filter((x) => c >= x).length;

/**
 * Check scene files. `files`: [{name, data}] where data is {situation, scenes}. `takenIds` (id -> file) is updated.
 * Returns errors, warnings, `log` (every message in print order, prefixed as check-scenes prints them) and the
 * checked scenes with keywords converted to ranks.
 */
export function checkScenes({ files, dict, takenIds, situations, splits = SPLITS }) {
  const errors = []; const warnings = []; const log = []; const scenes = [];
  const err = (msg) => { errors.push(msg); log.push('ERREUR ' + msg); };
  const warn = (msg) => { warnings.push(msg); log.push('AVERT  ' + msg); };
  const segment = (zh) => segmentRanks(zh, dict, splits);
  for (const { name, data } of files) {
    const sit = data?.situation;
    if (!situations.has(sit)) err(`${name} : situation inconnue "${sit}"`);
    for (const sc of data?.scenes ?? []) {
      const tag = `${sit}/${sc.id ?? '?'}`;
      if (!sc.id || typeof sc.id !== 'string') { err(`${tag} : id manquant`); continue; }
      if (takenIds.has(sc.id)) err(`${tag} : id deja utilise (${takenIds.get(sc.id)})`);
      takenIds.set(sc.id, name);
      const lines = Array.isArray(sc.lines) ? sc.lines : [];
      if (lines.length < 4 || lines.length > 12) err(`${tag} : ${lines.length} repliques (4 a 12)`);
      lines.forEach((l, i) => {
        const t = `${tag}#${i + 1}`;
        if (!l || !l.zh || !l.pinyin || !l.en || !l.fr) { err(`${t} : champs manquants (speaker, zh, pinyin, en, fr)`); return; }
        const want = i % 2 === 0 ? 'enemy' : 'player';
        if (l.speaker !== want) err(`${t} : speaker "${l.speaker}", attendu "${want}" (alternance, l'interlocuteur commence)`);
        const han = [...l.zh].filter(isHan);
        if (han.length < 2 || han.length > 16) err(`${t} : ${han.length} caracteres (2 a 16) "${l.zh}"`);
        if (hasLatinPunct(l.zh)) err(`${t} : ponctuation latine dans le chinois (，？！ attendus) "${l.zh}"`);
        const bad = findSimplified(l.zh);
        if (bad.length) err(`${t} : caracteres simplifies [${bad.join('')}] "${l.zh}"`);
        const syl = splitSyllables(l.pinyin.replace(/[,，.。!！?？;；:：、'"“”‘’]/g, ' '));
        if (!syl || syl.length !== han.length) err(`${t} : pinyin ${syl ? syl.length : '?'} syllabes pour ${han.length} caracteres "${l.zh}" / "${l.pinyin}"`);
        if (segment(l.zh).ranks.length === 0) err(`${t} : aucun mot de la liste du jeu dans la replique "${l.zh}"`);
      });
      const present = new Set(lines.flatMap((l) => (l?.zh ? segment(l.zh).ranks : [])));
      const kw = (sc.keywords ?? []).filter((k) => dict.has(k) && present.has(dict.get(k)));
      const missing = (sc.keywords ?? []).filter((k) => !kw.includes(k));
      if (kw.length === 0) err(`${tag} : aucun mot-cle valide (mots de la liste presents dans la scene, decoupes comme le jeu)`);
      if (missing.length) warn(`${tag} : mots-cles ignores (hors liste ou absents/decoupes autrement) : ${missing.join(' ')}`);
      scenes.push({ situation: sit, scene: { id: sc.id, ...(sc.topic ? { topic: sc.topic } : {}), lines, keywords: kw.map((k) => dict.get(k)) } });
    }
  }
  return { errors, warnings, log, scenes };
}
