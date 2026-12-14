// Controle de fichiers de scenes avant de les ajouter au jeu (agents d'ecriture, relecture) :
//   node scripts/check-scenes.mjs data/scenes/<fichier>.json [autres fichiers...]
// Pour chaque scene : champs, caracteres traditionnels, pinyin aligne (une syllabe par caractere), 2 a 16 caracteres
// par replique, repliques alternees en commencant par l'interlocuteur (enemy), 4 a 12 repliques, au moins un mot des
// 2000 mots du jeu dans CHAQUE replique (sinon la replique n'aurait pas de trou : la scene ne serait jamais jouee),
// mots-cles presents, identifiants uniques. Affiche aussi le niveau estime (1 a 5, quintiles de complexite du corpus
// actuel, meme formule que le jeu : longueur des repliques, rarete du vocabulaire, mots hors liste).
// Code de sortie 1 s'il y a des erreurs. N'ecrit rien.
import fs from 'node:fs';
import path from 'node:path';
import { checkScenes, complexity, levelCuts, levelOf } from './lib/scene-check.mjs';

const targets = process.argv.slice(2).map((f) => path.resolve(f));
if (targets.length === 0) { console.error('Usage : node scripts/check-scenes.mjs <fichier.json> [...]'); process.exit(2); }

const words = JSON.parse(fs.readFileSync('data/words-final.json', 'utf8'));
const dict = new Map(words.map((w) => [w.hanzi, w.rank]));
const SITUATIONS = new Set([...fs.readFileSync('src/game/situations.ts', 'utf8').matchAll(/\{ id: ['"]([a-z-]+)['"]/g)].map((m) => m[1]));

// Corpus actuel (hors fichiers controles) : identifiants deja pris et seuils des niveaux.
const dir = 'data/scenes';
const ids = new Map();
const corpus = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const full = path.resolve(dir, f);
  if (targets.includes(full)) continue;
  try {
    const data = JSON.parse(fs.readFileSync(full, 'utf8'));
    for (const sc of data.scenes ?? []) { ids.set(sc.id, f); if (Array.isArray(sc.lines) && sc.lines.length) corpus.push(complexity(sc.lines, dict).c); }
  } catch { /* fichier illisible : signale par validate-scenes */ }
}
const cut = levelCuts(corpus);

let errors = 0;
const rows = [];
for (const file of targets) {
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { errors++; console.log('ERREUR ' + `${path.basename(file)} : JSON invalide (${e.message})`); continue; }
  const r = checkScenes({ files: [{ name: path.basename(file), data }], dict, takenIds: ids, situations: SITUATIONS });
  errors += r.errors.length;
  for (const m of r.log) console.log(m);
  for (const { scene: sc } of r.scenes) {
    if (!sc.lines.length) continue;
    const k = complexity(sc.lines, dict);
    rows.push(`${sc.id.padEnd(28)} ${String(sc.lines.length).padStart(2)} rep. · ${k.avg.toFixed(1).padStart(4)} car./rep. · rang80 ${String(k.r80).padStart(4)} · niveau ${levelOf(k.c, cut)}`);
  }
}
console.log(rows.join('\n'));
console.log(errors ? `\n${errors} erreur(s)` : '\nAucune erreur.');
process.exit(errors ? 1 : 0);
