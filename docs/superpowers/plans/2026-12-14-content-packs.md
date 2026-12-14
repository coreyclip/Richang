# Content Packs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a player import one content pack (extra words, stroke data, scenes for existing situations) that the app merges at startup. The pack is built offline by a validating CLI, with an Anki adapter. Also ship a Linux AppImage.

**Architecture:**
- **Pure core:** the pack logic lives in `src/data/packCore.ts`. It has no imports except types, so Node can test it directly.
- **Startup:** `main.tsx` loads the stored pack from IndexedDB, merges it into the data modules in place, then dynamically imports `App`. Every module-level derived table (`DICT`, `BY_RANK`, `sceneSituation`, `SPLITS`) therefore sees the merged data.
- **Builder:** the Node builder under `scripts/packs/` reuses the scene rules, which are extracted from `check-scenes.mjs`.

**Tech Stack:** TypeScript 5, React 19, Vite 8, Electron 44, Node 22 (`node --test`, `--experimental-strip-types`), `hanzi-writer-data`, AnkiConnect (localhost:8765), electron-builder.

**Spec:** `docs/superpowers/specs/2026-12-13-content-packs-design.md`

## Global Constraints

- **Network:** no network access from the app, and no AI calls anywhere in the app.
- **Pack file:**
  - `format: "richang-pack"`, `version: 1`
  - pack words have `tier: 8` and `theme: "pack"`
  - scene ids are prefixed `<pack id>:`
- **Word ID:** `rank = 10_000_000 + (FNV-1a-32(hanzi) mod 2_000_000_000)`. Export `PACK_RANK_BASE = 10_000_000`.
- **One pack installed at a time.** Importing replaces it.
- **Pack word limits:**
  - longer than 5 characters (`MAX_WORD_LEN`) → rejected
  - hanzi already in the built-in list → skipped at build and at load, so the built-in word wins
- **Unknown ranks:** filtered in memory only, never removed from the saved `unlocked`.
- **Difficulty:** in `complexity`, a pack word counts as rank 1000. Built-in level cut-offs come from built-in scenes only.
- **`fr`:** falls back to the English meaning.
- **Dependencies:** no new runtime or dev dependencies. Tests use `node --test`.
- **Public repo:** `packs/` stays gitignored, and no Anki-derived content is committed. Only `docs/examples/pack-example/` (hand-made) is committed.
- **Comments:** new code comments are in English. Existing French comments are left alone.

## Review Focus

1. **Pack removed after its words were unlocked:** the app starts, those cards vanish from the deck, the save on disk keeps them, and re-importing brings them back. Test in Task 5.
2. **Pack file that is malformed or the wrong format:** the import is refused with a message, the existing pack is untouched, and the app still starts. Tests in Task 1 (`validatePack`) and Task 6 (manual).
3. **Pack word that duplicates a built-in word, or that upstream later adds:** the built-in rank is used in segmentation and progress, and the pack copy is ignored. Tests in Task 1 (`mergePack`) and Task 3 (builder).
4. **Saved run mid-encounter with a hand that contains a now-unknown rank:** the run returns to the map with no crash. Test in Task 5.
5. **Pack scene with no deck word in a line, a wrong pinyin syllable count, or Simplified characters:** the builder fails with the same messages as `check-scenes`. Test in Task 2.

---

### Task 1: Pack core (pure logic)

**Files:**
- Create: `src/data/packCore.ts`
- Create: `tests/packs/packCore.test.ts`
- Modify: `package.json` (script `"test": "node --experimental-strip-types --test tests/"`)

**Interfaces:**
- Produces:
  - `PACK_RANK_BASE = 10_000_000`
  - `PACK_TIER = 8`
  - `PACK_THEME = 'pack'`
  - `packRank(hanzi: string): number`
  - `interface PackV1 { format: 'richang-pack'; version: 1; id: string; name: string; builtAt: string; words: Word[]; focus: string[]; scenes: Record<string, Scene[]>; splits?: Record<string, string[]>; hanzi: Record<string, unknown> }`
  - `validatePack(raw: unknown, situations: Set<string>): { ok: true; pack: PackV1 } | { ok: false; error: string }`
  - `interface MergeTargets { words: Word[]; byRank: Map<number, Word>; scenes: Record<string, Scene[]>; splits: Record<string, unknown>; charData: Map<string, unknown> }`
  - `mergePack(t: MergeTargets, pack: PackV1): { added: number; skipped: string[]; priority: number[] }`. Here `priority` is pack word ranks in pack order, then focus words resolved to built-in ranks.
  - `effectiveRank(rank: number): number`, which returns 1000 when `rank >= PACK_RANK_BASE`
  - `splitKnown(unlocked: number[], known: (r: number) => boolean): { known: number[]; held: number[] }`
  - `withHeld(unlocked: number[], held: number[]): number[]`, which unions while keeping the order of `unlocked`
  - `priorityOrder(ordered: Word[], priority: number[]): Word[]`
- Import types only (`import type`), so Node strip-types can load the file.

- [ ] **Step 1: Write the failing tests**

`tests/packs/packCore.test.ts` (`node:test`, `node:assert/strict`). Each test:
- `packRank is deterministic and in range`: `packRank('冰箱') === packRank('冰箱')`, the result is `>= 10_000_000` and `< 2_010_000_000`, and `packRank('冰箱') !== packRank('過期')`.
- `validatePack rejects wrong format`: `{format:'x'}` gives `ok:false`, and so does `version:2`. A scene for an unknown situation gives an error that mentions the id. A scene id without the `<id>:` prefix gives `ok:false`.
- `mergePack skips built-in duplicates`: the targets hold a built-in `{rank:5, hanzi:'會議'}`. A pack word `會議` is not added and `skipped` contains `'會議'`. A pack word `冰箱` is added, and `byRank.get(packRank('冰箱'))` is that word.
- `mergePack priority order`: pack words `[A, B]` and focus `['會議']` give `priority` equal to `[rank(A), rank(B), 5]`.
- `mergePack appends scenes and char data`: `scenes.office` length grows by the pack's count, and `charData.has('冰')`.
- `splitKnown/withHeld round-trip`: `splitKnown([1, 99, 2], r => r < 50)` gives known `[1, 2]` and held `[99]`. `withHeld([1, 2], [99])` gives `[1, 2, 99]`. `withHeld([1, 99], [99])` gives `[1, 99]`.
- `priorityOrder`: words ranked 1..4 with priority `[3, 1]` come out ordered `3, 1, 2, 4`.
- `effectiveRank`: `effectiveRank(12)` is 12, and `effectiveRank(packRank('x'))` is 1000.

- [ ] **Step 2: Run them and confirm they fail.** Run `npm test`. Expected: FAIL, cannot find module `packCore.ts`.

- [ ] **Step 3: Implement `src/data/packCore.ts`.** FNV-1a 32-bit over the UTF-8 bytes (`TextEncoder`), using `Math.imul` and `>>> 0`.

- [ ] **Step 4: Run the tests and confirm they pass.** `npm test` passes, and `npm run typecheck` is clean.

- [ ] **Step 5: Commit.** `feat(packs): pure pack core (ids, validation, merge, held ranks)`

---

### Task 2: Shared scene checks

**Files:**
- Create: `scripts/lib/scene-check.mjs`
- Modify: `scripts/check-scenes.mjs` (it calls the lib; its output stays the same)
- Test: `tests/packs/scene-check.test.mjs`

**Interfaces:**
- Produces: `checkScenes({ files: {name, data}[], dict: Map<string,number>, takenIds: Map<string,string>, situations: Set<string> }) → { errors: string[], warnings: string[], scenes: {situation, scene: {id, topic, lines, keywords:number[]}}[] }`
  - The checks are exactly those now in `check-scenes.mjs`: line count 4–12, alternating speakers starting with enemy, 2–16 Han characters, Latin punctuation, Simplified characters, pinyin syllable count, at least one list word per line, keywords present, unique ids.
  - The message strings are kept as they are today.
- `complexity(lines, dict)` and `levelCuts(values: number[]): number[]` also move into the lib.

- [ ] **Step 1: Capture today's output as the baseline.** Run `node scripts/check-scenes.mjs data/scenes/office__1.json > /tmp/before.txt; echo $?`, and record both the output and the exit code.
- [ ] **Step 2: Write the failing tests.**
  - A fixture scene whose line has no dictionary word gives the error `aucun mot de la liste`.
  - 3 pinyin syllables for 4 characters gives the error `pinyin 3 syllabes pour 4`.
  - `後` passes, while a line containing `后` gives the error `simplifie`.
  - Keywords come back as ranks.
- [ ] **Step 3: Run them and confirm they fail** (module missing).
- [ ] **Step 4: Move the logic into the lib and make `check-scenes.mjs` a thin caller.**
- [ ] **Step 5: Verify.** `npm test` passes, and the check-scenes output diffed against `/tmp/before.txt` is identical with the same exit code.
- [ ] **Step 6: Commit.** `refactor(scripts): extract scene checks for reuse by the pack builder`

---

### Task 3: Pack builder, example pack and docs

**Files:**
- Create: `scripts/packs/build-pack.mjs`
- Create: `docs/examples/pack-example/{pack.json, words.json, focus.json, scenes/office__example.json}`
- Create: `docs/content-packs.md`
- Test: `tests/packs/build-pack.test.mjs`

**Interfaces:**
- Consumes:
  - `packRank` and `validatePack` (Task 1), imported from `../../src/data/packCore.ts`. The script therefore runs as `node --experimental-strip-types scripts/packs/build-pack.mjs <dir>`.
  - `checkScenes` and `complexity` (Task 2)
- Produces:
  - the CLI `npm run pack:build -- <dir>` (add the script)
  - the output file `<dir>/dist/<id>.richang-pack.json`
  - the function `buildPack(dir, { baseWords, situations }) → { pack, report: { skippedBuiltin: string[], rejected: string[], resegmented: string[], lostKeywords: string[], levelChanges: string[], missingStrokes: string[] } }`

Source formats:
- **`words.json`:** `[{hanzi, pinyin, zhuyin: string[], en: string[], fr?: string[], pos?: string, example?: {zh, pinyin, en, fr?}}]`
- **Scene files:** the same format as `data/scenes/*.json`. Scene ids are written without the prefix, and the builder adds `<id>:`.

Builder rules, from the spec:
- Drop built-in duplicates and move them into focus.
- Reject words longer than 5 characters.
- Pinyin syllable count, and `zhuyin.length`, must equal the number of Han characters.
- Fill `fr` from `en` when it is missing.
- Fail on a rank collision.
- Read stroke data from `node_modules/hanzi-writer-data/<char>.json` for characters missing from `src/data/generated/hanzi-index.json`. Fail if a file is missing.
- Re-segment every built-in scene line with the merged dictionary and the pack splits, and report.

The example pack has 3 words that are not in the built-in list (`冰箱`, `過期`, `浪費`), focus `['會議']`, and one 4-line office scene that uses them.

- [ ] **Step 1: Write the failing tests.**
  - Building `docs/examples/pack-example` gives `validatePack(pack).ok === true`.
  - `pack.words.length === 3`, and every rank is `>= 10_000_000`.
  - `pack.scenes.office[0].id` starts with `example:`.
  - `pack.hanzi` contains the characters that are not built in.
  - A temp copy with an added built-in word puts that word in `report.skippedBuiltin` and in `pack.focus`.
  - A 6-character word lands in `report.rejected`.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement the builder and the example pack.** Also write `docs/content-packs.md`, which covers the source formats, the rules, the commands, and the rule that personal packs live in `packs/` (gitignored).
- [ ] **Step 4: Verify.** `npm test` passes, and `npm run pack:build -- docs/examples/pack-example` prints the report and writes the dist file. Add `docs/examples/pack-example/dist/` to `.gitignore`.
- [ ] **Step 5: Commit.** `feat(packs): offline pack builder with example pack and docs`

---

### Task 4: App loading and merge

**Files:**
- Create: `src/data/packs.ts` (IndexedDB plus the merge into live modules)
- Modify:
  - `src/main.tsx`: await the packs, then `import('./App')`
  - `src/data/hanzi.ts`: overlay `PACK_CHARS: Map<string, unknown>`, which `hasCharData` and `loadCharData` check first
  - `src/data/words.ts`: export `addTheme(info)`
  - `src/game/run.ts`: `complexity` uses `effectiveRank`; `sceneLevel` cut-offs come from built-in scenes only (`!id.includes(':')`), and pack scenes get `1 + cuts.filter(c => value >= c).length`

**Interfaces:**
- Consumes: `validatePack`, `mergePack` and `PACK_*` (Task 1)
- Produces, from `src/data/packs.ts`:
  - `getStoredPack(): Promise<unknown | null>`
  - `storePack(raw: unknown): Promise<void>`
  - `removeStoredPack(): Promise<void>`
  - `initPacks(): Promise<PackStatus>`, where `PackStatus = { pack: { id, name, words: number, scenes: number } | null; error: string | null; priority: number[] }`
  - `PACK_STATUS: PackStatus`, a module-level value set by `initPacks`
- IndexedDB details:
  - database `richang-packs`, version 1, store `packs`, key `'current'`
  - call `navigator.storage?.persist?.()` once

`initPacks` does the following:
1. Read the stored pack and validate it against `SITUATIONS` ids.
2. Call `mergePack` with `{ words: WORDS, byRank: WORD_BY_RANK, scenes: SCENES, splits: splitsJson, charData: PACK_CHARS }`.
3. Push `{ id: 'pack', label: pack.name, labelEn: pack.name, hue: 160 }` through `addTheme`.
4. Push `WORDS.length` onto `TIER_LIMITS` when any word was added.

On any error it records the error and merges nothing.

- [ ] **Step 1: Implement the changes above.**
- [ ] **Step 2: Run `npm run typecheck` and confirm it is clean.**
- [ ] **Step 3: Check that the app starts with no pack stored.** Run `npm run build && npx electron .` and take a screenshot: the home screen should be unchanged, with the deck count total at 2567.
- [ ] **Step 4: Inject the example pack.** In the Electron devtools console, run `(await import('/src/data/packs.ts'))`. If that isn't reachable in the built app, use a temporary `?devpack` dev-mode hook guarded by `import.meta.env.DEV`. Reload, and expect the total to become 2570.
- [ ] **Step 5: Commit.** `feat(packs): load stored pack at startup and merge into game data`

---

### Task 5: Held ranks and stale encounters

**Files:**
- Modify: `src/platform/storage.ts`
- Modify: `src/data/packCore.ts` (add `dropStale`)
- Test: `tests/packs/packCore.test.ts`

**Interfaces:**
- Produces: `dropStale(state: AppState, known: (r: number) => boolean): AppState`.
  - If the `run.encounter` hand, pile or any line segment rank is unknown, set `encounter: null`, and if `phase === 'battle'` set `phase: 'map'`.
  - If the drill encounter has an unknown rank, set `drill: null`.
  - If a `run.reward.choices` rank is unknown, set `reward: null`.
- Changes in `storage.ts`:
  - `loadState` applies `splitKnown` (keeping `held` in a module variable) and then `dropStale`.
  - `saveState` and `exportState` serialize `unlocked: withHeld(state.unlocked, held)`.

- [ ] **Step 1: Write the failing tests.**
  - `dropStale clears encounter with unknown hand rank`: `run.encounter.hand` is `[1, 99]` with known `r < 50`. Expected `encounter === null` and `phase === 'map'`.
  - `dropStale keeps valid state untouched`: the output deep-equals the input.
  - `drill with unknown segment rank is dropped`.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Verify.** `npm test` passes and `npm run typecheck` is clean.
- [ ] **Step 5: Commit.** `feat(packs): keep unknown deck ranks in the save, drop stale encounters`

---

### Task 6: Unlock order, Settings and Words UI

**Files:**
- Modify:
  - `src/core/types.ts`: `Settings.packFirst: boolean`, default `true`
  - `src/game/run.ts`: `nextUnlockables` applies `priorityOrder(..., PACK_STATUS.priority)` when `packFirst` is set
  - `src/core/session.ts`: same, for new cards in sessions
  - `src/screens/Settings.tsx`: a Content packs section
  - `src/screens/Words.tsx`: the tier-8 chip
  - `src/i18n.ts`
- Test: `tests/packs/packCore.test.ts`, already covering `priorityOrder` (Task 1)

The Settings section:
- shows the pack name, word count and scene count, or "No pack"
- shows `PACK_STATUS.error` when set
- has an "Add pack" button: a hidden `<input type=file accept=".json,application/json">` that reads the file, runs `validatePack`, and on failure shows a toast with the error and stores nothing; on success it calls `storePack` and then `location.reload()`
- has a "Remove" button that calls `removeStoredPack` and then reloads
- has a `packFirst` toggle labelled "Pack words first"

The Words chip for tier 8 reads "My words" / "Mes mots".

New i18n keys, in both `en` and `fr`: `packs`, `packNone`, `packAdd`, `packRemove`, `packInvalid`, `packWords`, `packScenes`, `packFirst`, `packFirstHint`, `myWords`.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Run `npm run typecheck` and confirm it is clean.**
- [ ] **Step 3: Test by hand in Electron.**
  1. Add the example pack: Settings shows "example", 3 words, 1 scene. Words has a "My words" chip with 3 words. Learn offers `冰箱` / `過期` / `浪費` first.
  2. Add a garbage `.json`: a toast appears and the pack is unchanged.
  3. Unlock `冰箱`, then remove the pack: the deck drops it, and `progress.json` under the Electron userData folder still lists its rank in `unlocked`.
  4. Re-add the pack: `冰箱` is back in the deck.
- [ ] **Step 4: Commit.** `feat(packs): settings import/remove, pack-first unlock order, My words tier`

---

### Task 7: Anki adapter

**Files:**
- Create: `scripts/packs/from-anki.mjs`
- Create: `scripts/packs/ruby.mjs` (a parser that works without a network)
- Test: `tests/packs/ruby.test.mjs`

**Interfaces:**
- Produces:
  - `parseNestedRuby(html: string) → { zh: string, pinyin: string } | null`
  - `parsePronunciation(s: string) → { pinyin: string, zhuyin: string[] } | null`
  - the CLI `npm run pack:anki -- --deck "<deck>" --out <dir>/words.json [--fields hanzi=Hanzi,meaning=Meaning,pron=Pronunciation,example=Example,exampleEn=ExampleEN]`, which talks only to `http://localhost:8765`

Parsing rules:
- `Pronunciation` is written as `pinyin / zhuyin`.
- `Meaning` is split on `;`.
- HTML tags are stripped from the fields.
- A note whose example fails to parse keeps the word with no example and is listed in stderr.

- [ ] **Step 1: Write the failing tests.**
  - `parseNestedRuby('<ruby><ruby>冰<rt>ㄅㄧㄥ</rt></ruby><rt>bīng</rt></ruby><ruby><ruby>箱<rt>ㄒㄧㄤ</rt></ruby><rt>xiāng</rt></ruby>。')` gives `{zh:'冰箱。', pinyin:'bīng xiāng。'}`. The punctuation is kept, and the builder's syllable splitter ignores it.
  - Plain text with no ruby gives `null`.
  - `parsePronunciation('tāmen / ㄊㄚ ˙ㄇㄣ')` gives `{pinyin:'tāmen', zhuyin:['ㄊㄚ','˙ㄇㄣ']}`.
- [ ] **Step 2: Run them and confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Verify.** `npm test` passes. Then run the CLI against the local Anki with output to `packs/<personal>/words.json` (gitignored): it reports the note count and any notes it couldn't parse.
- [ ] **Step 5: Commit.** `feat(packs): AnkiConnect adapter for pack words`. The commit holds code and tests only.

---

### Task 8: Linux AppImage

**Files:**
- Modify: `electron-builder.yml`. Add a `linux` section:
  - `target: [AppImage]`
  - `icon: build/icon.png`
  - `category: Education`
  - `artifactName: "${productName}_v${version}_${arch}.${ext}"`
- Modify: `scripts/electron-build.mjs`. The platform flag comes from `process.platform`: `win32` gives `--win`, `linux` gives `--linux`, and `darwin` gives `--mac`.
- Modify: `src/platform/storage.ts`. `platformName()` returns `'Linux'` when the Electron user agent contains `Linux`; otherwise it returns `'Windows'` as today.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Build it.** Run `npm run electron:build`. Expected: `release/Richang_v0.1.1_x86_64.AppImage`.
- [ ] **Step 3: Check that it runs.** `chmod +x` the AppImage and launch it. The window opens. A pack stored in the dev run does not carry over, because the userData path may differ; add the example pack again and confirm it loads.
- [ ] **Step 4: Commit.** `build: Linux AppImage target`

---

### Task 9: First personal pack (local only, nothing committed)

- [ ] **Step 1: Pull the words.** Run `npm run pack:anki` for the player's class deck into `packs/corey/words.json`, and create `packs/corey/pack.json` with id `corey` and name "My words".
- [ ] **Step 2: Write the scenes.** Write 6–10 scenes in `packs/corey/scenes/` for existing situations (office, clinic, pharmacy, landlord, night-market, convenience-store), built mainly from the pack words, following `docs/content-packs.md`.
- [ ] **Step 3: Build and fix.** Run `npm run pack:build -- packs/corey`, fix every error, and read the re-segmentation report.
- [ ] **Step 4: Import and play.** Import `packs/corey/dist/corey.richang-pack.json` into the AppImage, play one pack scene in Situations mode, and take a screenshot.
- [ ] **Step 5: Confirm nothing personal is staged.** `git status` should show nothing under `packs/`.
