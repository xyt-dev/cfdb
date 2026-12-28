# Practice Filters & Spoiler-Free Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add spoiler-free tag hiding, solved-status filtering, OR/AND tag matching, random problem picking, and `id-desc` default sorting to `cfdb` without adding backend write state.

**Architecture:** Place pure filter normalization, URL query serialization, problem filtering/sorting, random problem selection, and tag-visibility rules in a zero-dependency UMD module `practice_filters.js` (mirroring `reader_payload.js`), served read-only by `server.py`. Wire the controls, bilingual copy, `localStorage` spoiler toggle, and detail-header reveal flow in `index.html`, verified by `node:test` and `unittest`.

**Tech Stack:** Vanilla JavaScript (UMD + browser script), HTML/CSS custom properties, Python 3 stdlib `http.server`, `node:test` + `vm`, Python `unittest`.

**Spec:** `docs/superpowers/specs/2026-12-28-practice-filters-design.md`

## Global Constraints

- Zero external runtime dependencies; Python 3.10+ stdlib and vendored/local assets only.
- `server.py` GET routes remain strictly read-only, network-free, and mutation-free; `cfdb/solutions/` (`hasSolution`) remains the sole solved-state source of truth.
- Preserve existing `tests/reader_payload.test.js` invariants: `<div class="filters"><div class="filter-actions">` ordering keeps `#rebuild-btn` before `onclick="resetFilters()"` and before `<label data-i18n="ratingMin">`; existing JS section comments used by VM slices remain intact.
- Use existing theme CSS variables (`--bg`, `--surface`, `--surface2`, `--border`, `--text`, `--subtext`, `--accent`, `--teal`) with stable EN/ZH dimensions.
- Every user-visible string has both `I18N.en` and `I18N.zh` entries.

## Review Focus

- **Language switch (`文/En`) while `Hide Tags` is on:** `rebuildDetail()` must keep tags hidden if unrevealed on the Statement tab, and keep them visible if already revealed or on the Editorial tab, never reverting to the unmasked `detailMeta` string. (Pinned in Task 2.)
- **Navigating to a second problem after revealing tags on the first:** `showDetail(p)` must reset `tagsRevealedForCurrent = false` so revealing problem A never leaks problem B's tags. (Pinned in Task 2.)
- **Malformed or tampered URL query parameters (`?status=foo&tagMode=xor&sort=bad&page=-3`):** `parseFilterParams()` must normalize invalid values to safe defaults (`all`, `or`, `id-desc`, `1`) without throwing or returning an empty sort comparator. (Pinned in Task 1.)
- **Random pick boundary cases (empty list or 100% solved list):** `pickRandomProblem()` returns `null` on empty lists (and `#random-btn` is disabled), prefers unsolved items when `preferUnsolved` is true, and falls back to all items when every filtered problem is already solved. (Pinned in Task 1 and Task 2.)
- **Multi-tag `AND` mode with 0 tags, missing/empty `problem.tags`, and `resetFilters()`:** 0 selected tags matches all problems in both `or` and `and` modes; `and` excludes problems with empty/missing `tags`; `resetFilters()` resets `status` (`all`), `tagMode` (`or`), and `sort` (`id-desc`) while preserving the user's `Hide Tags` preference. (Pinned in Task 1 and Task 2.)

---

### Task 1: Pure `practice_filters.js` Module & Read-Only Server Route

**Files:**
- Create: `practice_filters.js`
- Create: `tests/practice_filters.test.js`
- Modify: `server.py`
- Modify: `tests/test_editorial_server.py`
- Modify: `tests/test_v2_only_source.py`

**Interfaces:**
- Consumes: Problem objects shaped `{ id, contestId, index, name, rating, solvedCount, tags, hasSolution }`.
- Produces: UMD global `CFDBPracticeFilters` (and CommonJS exports) with:
  - Constants: `DEFAULT_SORT = "id-desc"`, `DEFAULT_STATUS = "all"`, `DEFAULT_TAG_MODE = "or"`
  - `normalizeFilterState(raw)` → `{ rmin, rmax, solved, search, sort, status, tagMode, tags, page }`
  - `parseFilterParams(searchString)` → normalized state
  - `serializeFilterParams(state)` → query string without leading `?` (omits defaults `sort === "id-desc"`, `status === "all"`, `tagMode === "or"`, `page <= 1`, empty strings/tags)
  - `filterAndSortProblems(problems, state)` → `{ items, solvedCount }`
  - `pickRandomProblem(items, options)` (`{ preferUnsolved = false, rng = Math.random }`) → selected problem or `null`
  - `shouldShowProblemTags({ hideTags, revealedForCurrent, currentTab })` → `boolean`
- HTTP route: `GET /practice_filters.js` → `200`, `application/javascript; charset=utf-8`, `Cache-Control: no-store`; nested paths like `/nested/practice_filters.js` → `404`.

- [ ] **Step 1: Write failing unit tests for `practice_filters.js` and `/practice_filters.js`**

In `tests/practice_filters.test.js`, require `../practice_filters.js` and add `node:test` cases asserting:
```js
test("parseFilterParams normalizes defaults and invalid values", () => {
	assert.deepEqual(parseFilterParams(""), {
		rmin: "",
		rmax: "",
		solved: "",
		search: "",
		sort: "id-desc",
		status: "all",
		tagMode: "or",
		tags: [],
		page: 1,
	});
	assert.deepEqual(
		parseFilterParams("?status=bogus&tagMode=xor&sort=invalid&page=-3&tags=dp,,trees,dp"),
		{
			rmin: "",
			rmax: "",
			solved: "",
			search: "",
			sort: "id-desc",
			status: "all",
			tagMode: "or",
			tags: ["dp", "trees"],
			page: 1,
		},
	);
});

test("serializeFilterParams omits defaults and preserves non-default overrides", () => {
	assert.equal(serializeFilterParams(parseFilterParams("")), "");
	assert.equal(
		serializeFilterParams({
			rmin: "1200",
			rmax: "1600",
			solved: "",
			search: "tree",
			sort: "id-asc",
			status: "unsolved",
			tagMode: "and",
			tags: ["dp", "trees"],
			page: 2,
		}),
		"rmin=1200&rmax=1600&search=tree&sort=id-asc&status=unsolved&tagMode=and&tags=dp%2Ctrees&page=2",
	);
});

test("filterAndSortProblems supports status, OR/AND tags, missing tags, and default id-desc sort", () => {
	const sample = [
		{ id: "1000A", contestId: 1000, index: "A", name: "Alpha", rating: 1200, solvedCount: 500, tags: ["dp"], hasSolution: true },
		{ id: "1900A", contestId: 1900, index: "A", name: "Beta", rating: 1400, solvedCount: 300, tags: ["dp", "trees"], hasSolution: false },
		{ id: "1900B", contestId: 1900, index: "B", name: "Gamma", rating: null, solvedCount: 100, tags: [], hasSolution: false },
		{ id: "1500C", contestId: 1500, index: "C", name: "Delta", rating: 1400, solvedCount: 800, hasSolution: true },
	];
	const defaultRes = filterAndSortProblems(sample, parseFilterParams(""));
	assert.deepEqual(defaultRes.items.map((p) => p.id), ["1900A", "1900B", "1500C", "1000A"]);
	assert.equal(defaultRes.solvedCount, 2);

	const unsolvedRes = filterAndSortProblems(sample, { status: "unsolved" });
	assert.deepEqual(unsolvedRes.items.map((p) => p.id), ["1900A", "1900B"]);
	assert.equal(unsolvedRes.solvedCount, 0);

	const solvedRes = filterAndSortProblems(sample, { status: "solved" });
	assert.deepEqual(solvedRes.items.map((p) => p.id), ["1500C", "1000A"]);
	assert.equal(solvedRes.solvedCount, 2);

	const orRes = filterAndSortProblems(sample, { tags: ["dp", "trees"], tagMode: "or" });
	assert.deepEqual(orRes.items.map((p) => p.id), ["1900A", "1000A"]);

	const andRes = filterAndSortProblems(sample, { tags: ["dp", "trees"], tagMode: "and" });
	assert.deepEqual(andRes.items.map((p) => p.id), ["1900A"]);

	const emptyTagsAnd = filterAndSortProblems(sample, { tags: [], tagMode: "and" });
	assert.equal(emptyTagsAnd.items.length, 4);
});

test("pickRandomProblem handles empty lists, prefers unsolved, and falls back when all solved", () => {
	assert.equal(pickRandomProblem([], { preferUnsolved: true, rng: () => 0 }), null);
	const mixed = [
		{ id: "1A", hasSolution: true },
		{ id: "2A", hasSolution: false },
		{ id: "3A", hasSolution: false },
	];
	assert.equal(pickRandomProblem(mixed, { preferUnsolved: true, rng: () => 0 }).id, "2A");
	assert.equal(pickRandomProblem(mixed, { preferUnsolved: true, rng: () => 0.99 }).id, "3A");
	assert.equal(pickRandomProblem(mixed, { preferUnsolved: false, rng: () => 0 }).id, "1A");

	const allSolved = [
		{ id: "1A", hasSolution: true },
		{ id: "2A", hasSolution: true },
	];
	assert.equal(pickRandomProblem(allSolved, { preferUnsolved: true, rng: () => 0.75 }).id, "2A");
});

test("shouldShowProblemTags obeys hideTags, per-problem reveal, and editorial tab", () => {
	assert.equal(shouldShowProblemTags({ hideTags: false, revealedForCurrent: false, currentTab: "statement" }), true);
	assert.equal(shouldShowProblemTags({ hideTags: true, revealedForCurrent: false, currentTab: "statement" }), false);
	assert.equal(shouldShowProblemTags({ hideTags: true, revealedForCurrent: true, currentTab: "statement" }), true);
	assert.equal(shouldShowProblemTags({ hideTags: true, revealedForCurrent: false, currentTab: "editorial" }), true);
});
```

In `tests/test_editorial_server.py`, extend the static JS route test (next to `/reader_payload.js`) to assert `/practice_filters.js` returns `200`, `application/javascript; charset=utf-8`, `Cache-Control: no-store`, exact file bytes, and `/nested/practice_filters.js` returns `404`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/practice_filters.test.js` and `python3 -m unittest tests.test_editorial_server -v`
Expected: FAIL (`Cannot find module '../practice_filters.js'` and `404` on `/practice_filters.js`).

- [ ] **Step 3: Implement `practice_filters.js`, serve it in `server.py`, and register it in `tests/test_v2_only_source.py`**

- Create `practice_filters.js` using the exact UMD wrapper pattern from `reader_payload.js`, exporting `CFDBPracticeFilters` with the exact interface above.
  - `id-desc` comparator: `b.contestId - a.contestId || a.index.localeCompare(b.index)` (newest contest first, with problems inside each contest ordered A → B → C).
  - Note on `rating` filtering: preserve existing behavior (`if (p.rating && (p.rating < rmin || p.rating > rmax)) return false; if (!p.rating && rmin > 0) return false;`).
  - Note on `pickRandomProblem`: clamp `Math.floor(rng() * pool.length)` into `[0, pool.length - 1]` so `rng() === 1` cannot overflow.
- In `server.py` (`Handler.do_GET`), add `elif u.path == "/practice_filters.js":` mirroring `/reader_payload.js`.
- In `tests/test_v2_only_source.py`, add `ROOT / "practice_filters.js"` to the scanned `paths` list.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/practice_filters.test.js && python3 -m unittest tests.test_editorial_server tests.test_v2_only_source -v`
Expected: PASS.

- [ ] **Step 5: Commit Task 1**

```bash
git add practice_filters.js server.py tests/practice_filters.test.js tests/test_editorial_server.py tests/test_v2_only_source.py
git commit -m "feat: add practice_filters helper module and read-only route"
```

---

### Task 2: Practice Controls, Spoiler-Free Mode, Random Pick & i18n in `index.html`

**Files:**
- Modify: `index.html`
- Modify: `tests/practice_filters.test.js`

**Interfaces:**
- Consumes: `CFDBPracticeFilters` (`DEFAULT_SORT`, `DEFAULT_STATUS`, `DEFAULT_TAG_MODE`, `parseFilterParams`, `serializeFilterParams`, `filterAndSortProblems`, `pickRandomProblem`, `shouldShowProblemTags`).
- DOM IDs & hooks introduced in `index.html`:
  - `<script src="/practice_filters.js"></script>` in `<head>`
  - `.filter-actions`: `#random-btn` (`onclick="openRandomProblem()"`) and `#hide-tags-btn` (`onclick="toggleHideTags()"`, `aria-pressed`) placed BEFORE `#rebuild-btn` and `resetFilters()`
  - Filter select: `#f-status` (`all` / `unsolved` / `solved`), `#f-sort` default `selected` on `id-desc`
  - Tag mode toggle inside `.tag-bar`: `#tag-mode-or` and `#tag-mode-and` (`onclick="setTagMode('or'|'and')"`, `aria-pressed`) above/beside `#tag-chips`
  - Detail meta inline reveal button when masked: `#reveal-tags-btn` (`onclick="revealCurrentTags()"`)
  - Global state: `tagMode` (`"or"` | `"and"`), `hideTags` (boolean persisted in `localStorage` key `"cfdb-hide-tags"` as `"1"` / `"0"`), `tagsRevealedForCurrent` (boolean reset to `false` in `showDetail(p)`)

- [ ] **Step 1: Add failing UI/VM tests in `tests/practice_filters.test.js`**

Add tests that load `index.html` markup and execute the relevant filter/render/detail script slices in `vm` (following `tests/reader_payload.test.js` style) to assert:
1. **Markup & i18n parity:**
   - `index.html` loads `/practice_filters.js`, contains `#random-btn`, `#hide-tags-btn`, `#f-status`, `#tag-mode-or`, `#tag-mode-and`, and `<option value="id-desc" selected`.
   - Every `data-i18n`, `data-i18n-title`, `data-i18n-ph`, `data-i18n-opt` key in `index.html` exists in both `I18N.en` and `I18N.zh`.
2. **Spoiler-free tag hiding lifecycle (`Review Focus` #1 & #2):**
   - With `hideTags = true`, `render()` renders a masked placeholder (`•••`) in `.tags-td` and never puts raw tag names into row text or `title`.
   - `showDetail(problemA)` sets `tagsRevealedForCurrent = false` and renders `#detail-meta` without `problemA.tags`, including `#reveal-tags-btn`.
   - Calling `rebuildDetail()` (simulating `文/En` language toggle) while `tagsRevealedForCurrent === false` and `currentTab === "statement"` keeps tags hidden.
   - Calling `revealCurrentTags()` sets `tagsRevealedForCurrent = true` and renders `problemA.tags` in `#detail-meta`; calling `rebuildDetail()` keeps them visible.
   - Calling `showDetail(problemB)` resets `tagsRevealedForCurrent = false` so `problemB.tags` stay hidden.
   - Calling `switchTab("editorial")` renders `problemB.tags` in `#detail-meta` automatically.
3. **State round-trip, `resetFilters()`, stats solved count, and random pick (`Review Focus` #4 & #5):**
   - `saveState()` / `restoreState()` round-trip `status`, `tagMode`, `sort`, `tags`, `page`.
   - `resetFilters()` resets `f-status` to `"all"`, `tagMode` to `"or"`, `f-sort` to `"id-desc"`, clears tags, and keeps `hideTags === true` untouched.
   - `render()` updates `#stats-line` with both filtered total and solved count, and sets `$("#random-btn").disabled = FILTERED.length === 0`.
   - `openRandomProblem()` calls `showDetail()` with an unsolved problem when `status === "all"` and unsolved items exist, falls back when all filtered items are solved, and is a no-op when `FILTERED` is empty.

- [ ] **Step 2: Run Node tests to verify the new UI tests fail**

Run: `node --test tests/practice_filters.test.js`
Expected: New UI tests FAIL; Task 1 pure tests PASS.

- [ ] **Step 3: Implement the UI, CSS, i18n, and JS wiring in `index.html`**

- Add `<script src="/practice_filters.js"></script>` directly after `<script src="/reader_payload.js"></script>`.
- Add concise CSS using existing variables for `.filter-actions` wrap support, `.practice-btn` / `.practice-btn.on` (active state when `hideTags` is on), `.tag-bar` + `.tag-mode` segmented pill (`OR` / `AND`), `.tags-masked`, `.stats-solved`, and `.reveal-tags-btn` inside `.detail-meta` (fixing `.detail-meta` layout to `display: flex; align-items: center; gap: 6px;` so the inline reveal button stays aligned on one line without height shift).
- Update `.filter-actions` markup: place `#random-btn` and `#hide-tags-btn` before `#rebuild-btn` and `resetFilters()`.
- Add Status `<select id="f-status">` (`all`, `unsolved`, `solved`) in `.filters`, switch `selected` on `#f-sort` to `id-desc`, and wrap `.tag-chips` with `.tag-bar` containing the `Any (OR)` / `All (AND)` toggle buttons.
- Add EN and ZH keys to `I18N`: `randomProblem`, `randomProblemTitle`, `hideTags`, `hideTagsTitle`, `tagsHidden`, `showTags`, `status`, `statusAll`, `statusUnsolved`, `statusSolved`, `tagMatch`, `tagModeOr`, `tagModeAnd`, `solvedSummary`, `detailMetaBase`.
- Wire `apply()`, `render()`, `saveState()`, `restoreState()`, `resetFilters()`, `toggleHideTags()`, `setTagMode()`, `openRandomProblem()`, `renderDetailMeta()`, `revealCurrentTags()`, `showDetail()`, `rebuildDetail()`, `switchTab()` to `CFDBPracticeFilters`.
- Bind `#f-status` `change` listener and initialize `hideTags` from `localStorage.getItem("cfdb-hide-tags") === "1"` at startup (updating `#hide-tags-btn` active class and `aria-pressed`).

- [ ] **Step 4: Run all automated tests**

Run:
```bash
node --test tests/reader_payload.test.js tests/practice_filters.test.js
python3 -m unittest discover -s tests -p 'test_*.py' -v
python3 -m py_compile content_model.py content_parser.py content_render.py content_cache.py content_codecs.py crawl_priority.py statement_model.py statement_parser.py statement_crawl.py statement_rebuild.py editorial_model.py editorial_parser.py editorial_rebuild.py cfcrawl.py server.py update.py
```
Expected: All suites PASS with 0 failures.

- [ ] **Step 5: Verify live UI in browser and commit Task 2**

Open `http://localhost:<port>` against the running `cfdb` server (or restart server after editing `server.py`), verify visually and interactively:
- Default sort is `ID ↓` (newest contests on top)
- Status filter (`All` / `Unsolved` / `Solved`) updates list & stats solved count
- Multi-tag `OR` vs `AND` filters accurately (`dp` + `trees`)
- `Hide Tags` masks table tags & detail header, survives reload & `文/En` toggle, reveals on `Show Tags` click or `📖 Editorial` switch, and re-hides on next problem
- `Random` opens an unsolved problem when available and disables when filtered list is empty

Then commit:
```bash
git add index.html tests/practice_filters.test.js
git commit -m "feat: add spoiler-free tags, status filter, AND/OR tags, and random pick"
```
