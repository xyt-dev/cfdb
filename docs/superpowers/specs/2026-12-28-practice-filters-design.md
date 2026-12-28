# Practice Filters & Spoiler-Free Mode Design

**Status:** Approved (Approach A)

**Date:** 2026-12-28

## Intent

Make `cfdb` a focused, spoiler-free workbench for systematic Codeforces training (rating-tiered grinding, single/multi-tag topic drills, unsolved queues, and virtual-contest blind solving) without changing its zero-dependency, read-only architecture.

## Approaches Considered

1. **Approach A — Lightweight Frontend Practice Upgrades (Selected):**
   Keep `cfdb/solutions/` (`hasSolution` from `/api/problems`) as the single solved-state source of truth. Extract pure filter/state/random-pick logic into a UMD helper module (`practice_filters.js`, mirroring `reader_payload.js`), serve it read-only from `server.py`, and wire all controls, spoiler-free mode, URL state, and EN/ZH copy in `index.html`.
   - *Tradeoff:* Zero extra backend state or sync bugs; relies on saving AC solutions into `solutions/`.
2. **Approach B — In-App Independent Checklist/Review Store (Rejected):**
   Add manual solved/review/bookmark tracking persisted in `localStorage` or a new backend JSON file.
   - *Tradeoff:* Allows marking problems without saving code, but creates dual sources of truth alongside `solutions/` and departs from read-only serving.

## Goals

- **Spoiler-free tag hiding (`Hide Tags` / `隐藏标签`):** Global toggle persisted in `localStorage` (`cfdb-hide-tags`). When enabled, masks tags in the list table and hides tags in the detail header until the user clicks `Show Tags` / `显示标签` for the current problem or opens the `📖 Editorial` tab.
- **Solved-status filter:** Filter by `All` / `Unsolved` / `Solved` using `hasSolution`, persisted in URL query parameter `status`, and show the solved count in the stats line (`Filtered: N problems (M solved)`).
- **Tag matching mode (`Any (OR)` / `All (AND)`):** Toggle persisted in URL query parameter `tagMode` (default `or` for backward compatibility; `and` enables multi-tag intersections such as `dp` + `trees`).
- **Random problem picker (`Random` / `随机一题`):** Opens a random problem from the current filtered list, preferring unsolved problems when `status === "all"` and any unsolved problem exists, falling back to all filtered problems otherwise, and disabled when the filtered list is empty.
- **Modern-first default sort:** Default sort changes from `id-asc` to `id-desc` (recent Codeforces problems first); `Default` resets `status`, `tagMode`, and `sort` (`id-desc`) while preserving the global `Hide Tags` preference.
- **Bilingual parity & test coverage:** Complete EN/ZH copy without layout shift, plus automated `node --test` and `unittest` coverage.

## Non-Goals & Anti-Goals

- No backend write APIs, databases, or secondary solved/review stores.
- No regressions to existing `/api/*` contracts, sandboxed reader iframe policy, or `.filter-actions` ordering (`#rebuild-btn` precedes `resetFilters()`).
- No tag leakage while `Hide Tags` is enabled (including on language toggle or navigating from a previously revealed problem to a new one).

## Constraints

- Zero external runtime dependencies (Python 3.10+ stdlib, vanilla JS/HTML/CSS, optional Node.js built-in `node:test`).
- Theme styling uses existing CSS variables (`--bg`, `--surface`, `--surface2`, `--border`, `--text`, `--subtext`, `--accent`, `--teal`) across Gruvbox and Catppuccin.
- Preserve existing `reader_payload.test.js` DOM and comment anchor invariants.

## Left to the Builder

- Exact button widths and responsive spacing within `.filter-actions` and `.tag-bar` so EN/ZH switches do not jitter.
- Helper function internal implementation details as long as `practice_filters.js` interfaces and tests match the plan.
