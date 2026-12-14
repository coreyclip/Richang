# Mark words as already known — design (short)

## Why
Adding a word to the deck means tracing it on the Learn screen, one word at a time. For a learner who already knows hundreds of words, that is a slog. They need a fast way to say "I know these" without flooding tomorrow's reviews.

## Goals / non-goals
- Goal: bulk-add by frequency tier (A), and per word / per list from the Words screen (B).
- Goal: known words start well along the schedule, spread over the coming weeks, so the review queue stays manageable.
- Non-goal (later, "C"): marking known from Anki review history through the content pack.
- Anti-goal: one click producing hundreds of reviews due tomorrow.

## Approaches
- A. By tier: Settings button "I know everything up to T<n>". Fast, imprecise.
- B. Word by word: "I know this" in the Words detail, plus "mark this whole list known". Precise, slow.
- C. From Anki: pack carries a known list. Automatic, only covers carded words.
Picked: A + B together (A for bulk, B to correct). C deferred.

## Design
- Core `markKnown(state, ranks, now)` in `src/game/run.ts` (next to `unlockWord`):
  - skips words already in the deck (their progress is never touched)
  - for each new word: all four skills set to reps 2, ease 2.5, interval 7–28 days, picked deterministically from the rank so they spread out; due = now + interval
  - sets `known: now` on the word's progress and adds it to the deck
  - does not count toward the day's new-word limit
- Core `unmarkKnown(state, rank)`: removes a word from the deck and its progress, allowed only while it is still untouched since marking (has `known` and no skill reviewed after that time). Fixes tier mistakes without touching real study history.
- Settings: new "Already know some words?" row. Pick a tier (top 100 / 200 / 400 / 600 / 1000 / 2000) then press Mark known; the button shows the count and needs a second tap to confirm (no browser dialogs).
- Words screen:
  - word detail gets "I know this" (not in deck) or "Not known after all" (marked known, untouched)
  - the list gets "Mark all <n> known" for the current tier and theme filter, with the same two-tap confirm
  - this is also how pack words get marked (the "My words" chip)
- en and fr strings for every new label.
- Tests (node test runner): spread and range of due dates, deck words untouched, day counter untouched, unmark allowed only while untouched, unknown ranks ignored.

## Builder's calls
- The exact spread range (7–28 days) and the confirm wording.
