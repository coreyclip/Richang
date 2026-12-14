// Parsers for the "Chinese Class" Anki note fields. No network.

const stripTags = (s) => s.replace(/<[^>]*>/g, '');

/**
 * Nested ruby (`<ruby><ruby>字<rt>zhuyin</rt></ruby><rt>pinyin</rt></ruby>`) -> characters and spaced pinyin.
 * Text between ruby groups (punctuation) is kept in both. Returns null when there is no nested ruby.
 */
export function parseNestedRuby(html) {
  const re = /<ruby>\s*<ruby>([^<]*)<rt>[^<]*<\/rt>\s*<\/ruby>\s*<rt>([^<]*)<\/rt>\s*<\/ruby>/g;
  let zh = ''; const py = []; let last = 0; let found = false; let m;
  while ((m = re.exec(html))) {
    const between = stripTags(html.slice(last, m.index));
    if (between) { zh += between; if (py.length) py[py.length - 1] += between.trim(); }
    zh += m[1];
    py.push(m[2].trim());
    last = re.lastIndex; found = true;
  }
  if (!found) return null;
  const tail = stripTags(html.slice(last));
  zh += tail;
  return { zh: zh.trim(), pinyin: (py.join(' ') + tail.trim()).trim() };
}

/** "tāmen / ㄊㄚ ˙ㄇㄣ" -> { pinyin, zhuyin: [...] }; null without the " / " separator. */
export function parsePronunciation(s) {
  const parts = stripTags(String(s)).split('/');
  if (parts.length !== 2) return null;
  const pinyin = parts[0].trim();
  const zhuyin = parts[1].trim().split(/\s+/).filter(Boolean);
  if (!pinyin || !zhuyin.length) return null;
  return { pinyin, zhuyin };
}

export { stripTags };
