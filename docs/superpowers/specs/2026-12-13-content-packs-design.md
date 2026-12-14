# Content packs: player-supplied words and scenes

Status: approved by Corey, 2026-12-13 (daily note)

## Intent

A player studying Taiwan Mandarin outside the game (a class, a flashcard deck, daily reading) wants Rìcháng to drill the vocabulary they are actually learning, and to meet those words in conversations at places the game already has.

Today every word and scene is compiled into the app from `data/`. Adding content means editing the repo and rebuilding for every platform, and any new word takes the next rank number, which collides with upstream when the original project adds words.

A content pack fixes that. It is one JSON file holding extra words, their stroke data, and extra scenes. A command-line builder makes and validates it offline. The player imports it in Settings, and the app merges it at startup. The app never makes a network call and never talks to an AI service: scenes are written ahead of time, by a person or with an assistant, and arrive as data.

## Goals

- One pack installed at a time (importing a second replaces the first). A player who wants more content rebuilds one pack from several sources. Supporting several packs at once means defining load order and cross-pack segmentation, which is left for later.
- Import, list and remove the pack from Settings, on Electron (Linux and Windows), Android, iOS and web.
- Pack words behave like built-in words: cards in the deck, Learn and Practice, the Words list, writing with stroke order, blanks in scenes.
- Pack scenes join existing situations and are picked by the same rules as built-in scenes.
- A word's ID stays the same across rebuilds of its pack, so progress survives a rebuild or a re-import.
- One builder command validates a pack with the same rules `check-scenes` applies to the built-in corpus.
- A separate adapter turns a flashcard export (AnkiConnect) into pack words. The pack format does not depend on Anki.

## Non-goals

- New situations: new places need a portrait, a background and a voice file, so they stay out of scope.
- Dubbed audio for pack scenes. They use the device's text-to-speech, as undubbed lines do today.
- Generating scenes inside the app, or any runtime network access.
- Syncing progress back to Anki.
- Editing packs inside the app.

## Anti-goals

- Fail if a pack can corrupt or silently drop progress on built-in words.
- Fail if importing a pack changes how built-in scenes play beyond what the builder reported.
- Fail if personal pack content ends up in the public repository: `packs/` is gitignored.

## Constraints from the current code

- Data is loaded once at module evaluation:
  - `WORDS`, `WORD_BY_RANK` and `TIER_LIMITS` in `src/data/words.ts`
  - `SCENES` in `src/data/scenes.ts`
  - `DICT`, `BY_RANK` and `MIXED` in `src/game/run.ts`
  - `sceneSituation` in `src/platform/voices.ts`
  - the lazy `LEVELS` cache in `run.ts`

  Packs must be merged before any of these consumers evaluate.
- Rank does three jobs today: progress key (`AppState.progress`, `unlocked`), unlock order (`nextUnlockables` walks rank order), and difficulty (`complexity` uses `log2(1 + r80)`; `commonCut` compares rank). A large pack rank breaks the last two unless they are handled.
- Segmentation is longest match against the dictionary, first entry wins, words up to 5 characters (`MAX_WORD_LEN`). Adding words can change how existing lines are cut.
- Scene rules (`check-scenes.mjs`):
  - 4–12 lines, alternating with the other person speaking first
  - each line 2–16 characters, in Traditional characters with full-width punctuation
  - one pinyin syllable per character
  - at least one list word in every line
  - keywords present in the scene

  Characters outside the list are allowed and only raise complexity.
- `fr` is required on words and scene lines.

## Approaches considered

- **A. Bake into the build.** Add words and scenes under `data/` and rebuild. Simplest, and it reuses everything. But every batch means a rebuild and reinstall on each device, and new ranks collide with upstream. Rejected.
- **B. Runtime content pack (chosen).** An offline-built pack file is imported at runtime and merged at startup. No rebuild per batch, the same file works on every platform, and IDs live outside upstream's range. It costs a startup loader, storage, and changes to how ranks feed ordering and difficulty.
- **C. Pack folder read at build time.** Tidier files than A, but it has the same rebuild cost. Dropped.

## Design

### Pack file

`<id>.richang-pack.json`:

```json
{
  "format": "richang-pack",
  "version": 1,
  "id": "my-pack",
  "name": "My words",
  "builtAt": "2026-12-13T00:00:00Z",
  "words": [ /* Word objects, see below */ ],
  "focus": ["會議", "準時"],
  "scenes": { "office": [ /* Scene objects, keywords as ranks */ ] },
  "splits": { "也是喔": ["也是", "~喔"] },
  "hanzi": { "冰": { /* hanzi-writer stroke data */ } }
}
```

- `words`: only words not already in the built-in list. Each is a full `Word`:
  - `rank` is the pack ID (below)
  - `tier` is 8
  - `theme` is `"pack"`
  - `pos` may be empty
  - `example` with `zh`, `pinyin`, `en`, `fr`
- `focus`: built-in words the player is studying, as hanzi. No new data; they only change unlock order (below).
- `scenes`: keyed by existing situation id. Each scene id is prefixed `<pack id>:` so it cannot collide with the corpus or with another pack.
- `splits`: optional segmentation exceptions in the same format as `src/data/segment-splits.json`. They are merged into the built-in exceptions before `src/game/lines.ts` evaluates, so a pack can fix a bad cut it causes.
- `hanzi`: stroke data from `hanzi-writer-data` for characters that are not in the built-in `hanzi-index.json`.

### Word IDs

`rank = 10_000_000 + (FNV-1a-32(hanzi) mod 2_000_000_000)`.

- It is deterministic: the same hanzi gets the same ID in every rebuild and in every pack, with no ledger file to lose.
- Two packs containing the same word share it, and the first loaded pack's definition wins.
- Collisions: the builder rejects a pack in which two different hanzi hash to the same ID. At a few thousand words in a two-billion space this is not expected. If it ever happens, the word is reported and skipped.
- At load time, a pack word whose hanzi exists in the built-in list is skipped, and the built-in word wins. This covers upstream later adding a word that was in a pack. Progress on the old pack ID stays in the save but no longer shows. Accepted.

### Loading

`src/data/packs.ts`:

- Storage: IndexedDB database `richang-packs`, one record for the installed pack. On load the app calls `navigator.storage.persist()`. iOS WKWebView can still evict IndexedDB; because of the rule in "Sanitizing saved state", eviction only hides pack words until the pack is re-imported, it never loses progress or deck membership. IndexedDB works the same in the Electron `app://` origin (registered `standard` and `secure`), the Capacitor webview and the browser, so no native code changes are needed. Packs are not stored in `AppState`, because `saveState` rewrites that on every update and web `localStorage` is small.
- `mergePacks(packs)` mutates the data modules in place:
  - pushes words into `WORDS`
  - sets `WORD_BY_RANK`
  - adds the `pack` theme to `THEMES` and `THEME_BY_ID`
  - pushes the pack tier limit onto `TIER_LIMITS`
  - appends scenes to `SCENES[situation]`
  - registers stroke data for `hasCharData` and `loadCharData`
- `main.tsx` awaits `loadPacks()` and `mergePacks()`, then does a dynamic `import('./App')`. That way `run.ts`, `voices.ts` and the screens evaluate after the merge. A pack that fails to parse or validate is skipped and reported in Settings; the app still starts.
- Adding or removing a pack stores the change, then reloads the app (`location.reload()`), so there is never a half-merged state.

### Sanitizing saved state

Unknown ranks are filtered in memory only, never deleted from the save. A pack can be missing temporarily (parse failure, evicted storage, a progress file moved to another device), and deleting would lose deck membership for good, because `migrate` only rebuilds `unlocked` when the field is absent.

- At load, ranks in `unlocked` that are not in `WORD_BY_RANK` are moved to a held list kept by the storage layer.
- `saveState` writes `unlocked` plus the held list, so the save on disk keeps them.
- Re-importing the pack makes them known again on the next start.

Before the first render the in-memory state is also cleaned of unknown ranks in:

- `unlocked`
- the saved run's encounter hand and pile
- the saved drill

A saved encounter whose lines refer to unknown ranks is dropped, and the run goes back to the map, as `migrate` already does for old formats. `progress` entries are always kept. The `WORD_BY_RANK.get(...)!` call sites in `Session.tsx` then only see known ranks.

### Unlock order

Pack words and focus words are offered first, in pack order, in `nextUnlockables` and in the session builder (`core/session.ts`). After them comes the normal frequency order. This is a setting (`Settings.packFirst`, default on) so a player can switch back to pure frequency order.

### Difficulty

For `complexity` and `commonCut`, a pack word counts as rank 1000: middle of the list, rare enough to be blank-eligible from day 1.

Built-in scene levels stay frozen: the quintile cut-offs are computed from built-in scenes only, as today, and pack scenes are placed into those bands by their own complexity. Importing a pack therefore does not move built-in scenes between levels, except where a changed cut changes a built-in scene's complexity, which the builder's report lists.

### UI

- Settings gains a Content packs section:
  - each installed pack's name, word count and scene count
  - Remove per pack
  - Add pack (a file input accepting `.json`, the same pattern `importState` uses on web)
  - any load error
- The Words screen gets a chip for tier 8, labelled "My words" / "Mes mots".
- New `i18n.ts` strings in English and French.

### Builder

These live under `scripts/packs/`, reusing `scripts/lib/`.

- **`lib/scene-check.mjs`:** the scene rules are extracted from `check-scenes.mjs` into a function that takes a dictionary and a set of taken ids. `check-scenes.mjs` keeps its current behaviour by calling it with the built-in data.
- **`build-pack.mjs <source dir>`** reads:
  - `pack.json` (`id`, `name`)
  - `words.json` (hanzi, pinyin, zhuyin, meanings, example)
  - `focus.json` (optional)
  - `scenes/*.json` (the same format as `data/scenes`)

  It then:
  1. drops words already in the built-in list (they move to focus automatically)
  2. rejects words longer than 5 characters
  3. assigns IDs
  4. checks pinyin and zhuyin syllable counts against the characters
  5. runs the scene checks against the merged dictionary
  6. computes keyword ranks
  7. collects stroke data, and fails if a character has none in `hanzi-writer-data`
  8. writes `<source dir>/dist/<id>.richang-pack.json`
- **Re-segmentation report:** the builder re-cuts every built-in scene line with the merged dictionary (pack splits included) and lists every line whose cut changes, built-in keywords that would disappear, and built-in scenes whose level would change. It is a warning, not a failure: a lost keyword only narrows which words that scene blanks. The fix, when wanted, is a pack split.
- **`from-anki.mjs`:** an adapter that reads notes from a named deck through AnkiConnect on `localhost:8765`, with a field map given on the command line. It writes `words.json`:
  - default field map, matching the note type it was first written for: `Hanzi`, `Meaning`, `Pronunciation` (written `pinyin / zhuyin`, e.g. `tāmen / ㄊㄚ ˙ㄇㄣ`), `Example`, `ExampleEN`
  - `Example` is nested ruby, one character per tag: `<ruby><ruby>字<rt>zhuyin</rt></ruby><rt>pinyin</rt></ruby>`, punctuation bare between tags. The adapter takes the characters from the base text and the pinyin from the outer `rt`
  - a note whose example does not parse keeps the word with no example, and is listed in the run report
  - `fr` copies the English meaning when the deck has no French (builder's call: the game requires `fr`, and an English fallback is better than an empty card)
- **Writing scenes:** `docs/content-packs.md` documents the source format and rules. It is the brief for whoever writes scenes, person or assistant. Scenes are written into `scenes/` and only reach the app through `build-pack`.

### Linux

The app already runs on Linux through Electron. A packaged Linux build (AppImage) is in scope (Corey, 2026-12-13): add an AppImage target to the Electron packaging so the app installs on Linux like the other platforms.

Pack scenes depend on text-to-speech. Whether Electron on Linux has a Chinese voice is unverified; if it has none, pack lines are silent.

## Decided by the player

- Approach B, runtime packs.
- No live AI connection in the app. Scenes are generated offline.
- Anki words are offered first as new cards (pack-first unlock order, default on) (2026-12-13).
- Ship a Linux AppImage (2026-12-13).
- First use: the player's own flashcard words and offline-written scenes, for testing locally. A pull request upstream may come later.

## Builder's calls (open to correction)

- IndexedDB for storage.
- Reloading after import or removal.
- Hash-based IDs.
- One pack at a time.
- Unknown ranks held in the save, filtered only in memory.
- Built-in scene levels frozen, pack scenes slotted into the built-in bands.
- Packs may carry segmentation splits; lost built-in keywords are a warning.
- Pack words count as rank 1000 for difficulty.
- `fr` falls back to English.
- Pack-first unlock order, behind a setting.
- `packs/` is gitignored. A small hand-made example pack under `docs/examples/` is committed and used to prove the loader.

## Left to the builder

- Exact IndexedDB wrapper (plain API, no new dependency).
- Settings layout.
- Error messages.
- How `orderMixed` treats tier 8. It groups by tier and theme, so one theme `pack` works without changes; confirm it.
