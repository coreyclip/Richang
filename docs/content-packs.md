# Content packs

A content pack adds words and scenes to the game without rebuilding it. You build a pack offline from a source folder, then import the single `.richang-pack.json` file in **Settings → Content packs**. The app stores it on the device and merges it at startup. It makes no network calls.

Only one pack is installed at a time; importing a new one replaces it. Removing a pack hides its words but keeps your progress on them, so re-importing brings them back.

## Source folder

```
my-pack/
├── pack.json        {"id": "my-pack", "name": "My words", "splits": {...optional}}
├── words.json       new words
├── focus.json       built-in words to offer early, e.g. ["會議"]
├── known.json       optional: words the learner already knows, e.g. ["會議"] (written by pack:anki)
└── scenes/          scene files, same format as data/scenes/*.json
```

- **`id`:** lowercase letters, digits and `-`. Scene ids are written without a prefix; the builder adds `<id>:`.
- **`words.json`:** `[{hanzi, pinyin, zhuyin: [...], en: [...], fr?: [...], pos?, example?: {zh, pinyin, en, fr?}}]`. `fr` falls back to `en`.
- **`splits`:** optional extra segmentation exceptions, same format as `src/data/segment-splits.json`.

## Rules the builder enforces

- A word already in the built-in list is skipped and moved into `focus`, so the built-in card is used.
- Words longer than 5 characters are rejected (the game cannot segment them).
- Pinyin syllables and `zhuyin` entries must match the number of characters.
- Each word gets a stable id: `10,000,000 + FNV-1a-32(hanzi) mod 2,000,000,000`. Two pack words with the same id fail the build.
- Scenes pass the same checks as `scripts/check-scenes.mjs`, against the built-in words plus the pack's words.
- Stroke data for characters the app doesn't ship is copied from `hanzi-writer-data`. A character with no stroke data fails the build.

The report also lists built-in scene lines whose segmentation changes with the pack's words, built-in keywords that would disappear, and built-in scenes whose level would change. These are warnings; add a pack `splits` entry to undo an unwanted cut.

## Commands

```bash
npm run pack:build -- docs/examples/pack-example     # writes <dir>/dist/<id>.richang-pack.json
npm run pack:anki -- --deck "中文::Class" --out packs/mine/words.json   # source words from a local Anki (AnkiConnect)
```

## Personal packs

Keep personal packs in `packs/`, which is gitignored. Packs built from your own flashcards should not be committed to a public repository.

## In the game

- Pack words appear under **My words** on the Words screen.
- With **Pack words first** on (the default), pack words and focus words are offered before the usual frequency order.
- If the pack has a `known` list, Settings shows **Words you know from Anki**: one button adds those words to the deck as already known (first review 1–4 weeks out). `pack:anki` fills it from notes with a card reviewed at an interval of 7+ days (`--known-days` to change). Headwords the builder cannot match to a word are listed in the build report.
- A pack word counts as a mid-frequency word (rank 1000) when the game rates a scene's difficulty. Built-in scene levels never move.
- Pack scenes have no recorded audio and use the system's text-to-speech voice.
