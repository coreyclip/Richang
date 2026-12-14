import raw from './generated/words.json';
import themesRaw from './generated/themes.json';
import type { ThemeInfo, Word } from '../core/types';

export const WORDS: Word[] = raw as Word[];
export const WORD_BY_RANK: Map<number, Word> = new Map(WORDS.map((w) => [w.rank, w]));
export const THEMES: ThemeInfo[] = themesRaw as ThemeInfo[];
export const THEME_BY_ID: Map<string, ThemeInfo> = new Map(THEMES.map((t) => [t.id, t]));
/** Paliers de frequence (rang maximum de chaque palier) ; le 7e : les mots des dialogues ajoutes apres les 2000. */
export const TIER_LIMITS = [100, 200, 400, 600, 1000, 2000, ...(WORDS.length > 2000 ? [WORDS.length] : [])];

export function themeOf(w: Word): ThemeInfo {
  return THEME_BY_ID.get(w.theme) ?? { id: w.theme, label: w.theme, labelEn: w.theme, hue: 0 };
}

/** Add a theme at startup (content packs), before any screen reads THEMES. */
export function addTheme(info: ThemeInfo): void {
  if (THEME_BY_ID.has(info.id)) return;
  THEMES.push(info);
  THEME_BY_ID.set(info.id, info);
}
