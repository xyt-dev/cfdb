const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");
const {
	DEFAULT_SORT,
	DEFAULT_STATUS,
	DEFAULT_TAG_MODE,
	normalizeFilterState,
	parseFilterParams,
	serializeFilterParams,
	filterAndSortProblems,
	pickRandomProblem,
	shouldShowProblemTags,
} = require("../practice_filters.js");

test("exports expected default filter constants", () => {
	assert.equal(DEFAULT_SORT, "id-desc");
	assert.equal(DEFAULT_STATUS, "all");
	assert.equal(DEFAULT_TAG_MODE, "or");
});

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
		parseFilterParams(
			"?status=bogus&tagMode=xor&sort=invalid&page=-3&tags=dp,,trees,dp",
		),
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
	assert.deepEqual(
		parseFilterParams(
			"?rmin=1200&rmax=1800&solved=500&search=tree&sort=rating-asc&status=unsolved&tagMode=and&tags=dp,trees&page=3",
		),
		{
			rmin: "1200",
			rmax: "1800",
			solved: "500",
			search: "tree",
			sort: "rating-asc",
			status: "unsolved",
			tagMode: "and",
			tags: ["dp", "trees"],
			page: 3,
		},
	);
});

test("serializeFilterParams omits defaults and round-trips overrides", () => {
	assert.equal(serializeFilterParams(normalizeFilterState({})), "");
	const custom = {
		rmin: "1200",
		rmax: "1600",
		solved: "",
		search: "tree",
		sort: "id-asc",
		status: "unsolved",
		tagMode: "and",
		tags: ["dp", "trees"],
		page: 2,
	};
	const qs = serializeFilterParams(custom);
	assert.equal(
		qs,
		"rmin=1200&rmax=1600&search=tree&sort=id-asc&status=unsolved&tagMode=and&tags=dp%2Ctrees&page=2",
	);
	assert.deepEqual(parseFilterParams("?" + qs), custom);
});

test("filterAndSortProblems supports status, OR/AND tags, missing tags, and default id-desc sort", () => {
	const sample = [
		{
			id: "1000A",
			contestId: 1000,
			index: "A",
			name: "Alpha",
			rating: 1200,
			solvedCount: 500,
			tags: ["dp"],
			hasSolution: true,
		},
		{
			id: "1900A",
			contestId: 1900,
			index: "A",
			name: "Beta",
			rating: 1400,
			solvedCount: 300,
			tags: ["dp", "trees"],
			hasSolution: false,
		},
		{
			id: "1900B",
			contestId: 1900,
			index: "B",
			name: "Gamma",
			rating: null,
			solvedCount: 100,
			tags: [],
			hasSolution: false,
		},
		{
			id: "1500C",
			contestId: 1500,
			index: "C",
			name: "Delta",
			rating: 1400,
			solvedCount: 800,
			hasSolution: true,
		},
	];
	const snapshotIds = sample.map((p) => p.id);

	const defaultRes = filterAndSortProblems(sample, parseFilterParams(""));
	assert.deepEqual(
		defaultRes.items.map((p) => p.id),
		["1900A", "1900B", "1500C", "1000A"],
	);
	assert.equal(defaultRes.solvedCount, 2);
	assert.deepEqual(
		sample.map((p) => p.id),
		snapshotIds,
	);

	const unsolvedRes = filterAndSortProblems(sample, { status: "unsolved" });
	assert.deepEqual(
		unsolvedRes.items.map((p) => p.id),
		["1900A", "1900B"],
	);
	assert.equal(unsolvedRes.solvedCount, 0);

	const solvedRes = filterAndSortProblems(sample, { status: "solved" });
	assert.deepEqual(
		solvedRes.items.map((p) => p.id),
		["1500C", "1000A"],
	);
	assert.equal(solvedRes.solvedCount, 2);

	const orRes = filterAndSortProblems(sample, {
		tags: ["dp", "trees"],
		tagMode: "or",
	});
	assert.deepEqual(
		orRes.items.map((p) => p.id),
		["1900A", "1000A"],
	);

	const andRes = filterAndSortProblems(sample, {
		tags: ["dp", "trees"],
		tagMode: "and",
	});
	assert.deepEqual(
		andRes.items.map((p) => p.id),
		["1900A"],
	);

	const emptyTagsAnd = filterAndSortProblems(sample, {
		tags: [],
		tagMode: "and",
	});
	assert.equal(emptyTagsAnd.items.length, 4);

	const ratingMinRes = filterAndSortProblems(sample, {
		rmin: "1200",
		rmax: "1400",
		sort: "solved-desc",
	});
	assert.deepEqual(
		ratingMinRes.items.map((p) => p.id),
		["1500C", "1000A", "1900A"],
	);

	const searchRes = filterAndSortProblems(sample, { search: "1900b" });
	assert.deepEqual(
		searchRes.items.map((p) => p.id),
		["1900B"],
	);
});

test("filterAndSortProblems honors rmax=0 without coercing to unbounded", () => {
	const problems = [
		{ id: "1000A", contestId: 1000, index: "A", rating: 1200, solvedCount: 500, tags: [] },
		{ id: "1900B", contestId: 1900, index: "B", rating: null, solvedCount: 100, tags: [] },
	];
	assert.deepEqual(
		filterAndSortProblems(problems, { rmax: "0" }).items.map((p) => p.id),
		["1900B"],
	);
	assert.deepEqual(
		filterAndSortProblems(problems, { rmax: 0 }).items.map((p) => p.id),
		["1900B"],
	);
	assert.deepEqual(
		filterAndSortProblems([problems[0]], { rmax: "0" }).items,
		[],
	);
	assert.deepEqual(
		filterAndSortProblems(problems, { rmax: "" }).items.map((p) => p.id),
		["1900B", "1000A"],
	);
});

test("pickRandomProblem handles empty lists, prefers unsolved, falls back when all solved, and clamps rng", () => {
	assert.equal(
		pickRandomProblem([], { preferUnsolved: true, rng: () => 0 }),
		null,
	);
	const mixed = [
		{ id: "1A", hasSolution: true },
		{ id: "2A", hasSolution: false },
		{ id: "3A", hasSolution: false },
	];
	assert.equal(
		pickRandomProblem(mixed, { preferUnsolved: true, rng: () => 0 }).id,
		"2A",
	);
	assert.equal(
		pickRandomProblem(mixed, { preferUnsolved: true, rng: () => 0.99 }).id,
		"3A",
	);
	assert.equal(
		pickRandomProblem(mixed, { preferUnsolved: true, rng: () => 1 }).id,
		"3A",
	);
	assert.equal(
		pickRandomProblem(mixed, { preferUnsolved: false, rng: () => 0 }).id,
		"1A",
	);

	const allSolved = [
		{ id: "1A", hasSolution: true },
		{ id: "2A", hasSolution: true },
	];
	assert.equal(
		pickRandomProblem(allSolved, { preferUnsolved: true, rng: () => 0.75 }).id,
		"2A",
	);
});

test("shouldShowProblemTags obeys hideTags, per-problem reveal, and editorial tab", () => {
	assert.equal(
		shouldShowProblemTags({
			hideTags: false,
			revealedForCurrent: false,
			currentTab: "statement",
		}),
		true,
	);
	assert.equal(
		shouldShowProblemTags({
			hideTags: true,
			revealedForCurrent: false,
			currentTab: "statement",
		}),
		false,
	);
	assert.equal(
		shouldShowProblemTags({
			hideTags: true,
			revealedForCurrent: true,
			currentTab: "statement",
		}),
		true,
	);
	assert.equal(
		shouldShowProblemTags({
			hideTags: true,
			revealedForCurrent: false,
			currentTab: "editorial",
		}),
		true,
	);
});

const INDEX_HTML_PATH = path.join(__dirname, "..", "index.html");

function makeMockElement(id = "", tag = "div") {
	const classes = new Set();
	const attrs = new Map();
	const listeners = new Map();
	return {
		id,
		tagName: tag.toUpperCase(),
		value: "",
		textContent: "",
		title: "",
		disabled: false,
		hidden: false,
		href: "",
		target: "",
		type: "",
		colSpan: 1,
		style: {},
		dataset: {},
		children: [],
		onclick: null,
		classList: {
			add: (...names) => names.forEach((n) => classes.add(n)),
			remove: (...names) => names.forEach((n) => classes.delete(n)),
			toggle: (name, force) => {
				if (force === undefined) {
					if (classes.has(name)) classes.delete(name);
					else classes.add(name);
				} else if (force) {
					classes.add(name);
				} else {
					classes.delete(name);
				}
			},
			contains: (name) => classes.has(name),
		},
		setAttribute(name, value) {
			attrs.set(name, String(value));
		},
		getAttribute(name) {
			return attrs.has(name) ? attrs.get(name) : null;
		},
		addEventListener(type, fn) {
			if (!listeners.has(type)) listeners.set(type, []);
			listeners.get(type).push(fn);
		},
		dispatch(type) {
			for (const fn of listeners.get(type) || []) fn();
		},
		replaceChildren(...nodes) {
			this.children = [...nodes];
		},
		appendChild(node) {
			this.children.push(node);
			return node;
		},
	};
}

function collectText(node) {
	if (!node) return "";
	const parts = [];
	if (node.textContent) parts.push(node.textContent);
	if (Array.isArray(node.children)) {
		for (const child of node.children) parts.push(collectText(child));
	}
	return parts.join(" ");
}

function collectTextAndTitles(node) {
	if (!node) return "";
	const parts = [];
	if (node.textContent) parts.push(node.textContent);
	if (node.title) parts.push(node.title);
	if (Array.isArray(node.children)) {
		for (const child of node.children) parts.push(collectTextAndTitles(child));
	}
	return parts.join(" ");
}

function findById(node, id) {
	if (!node) return null;
	if (node.id === id) return node;
	if (Array.isArray(node.children)) {
		for (const child of node.children) {
			const found = findById(child, id);
			if (found) return found;
		}
	}
	return null;
}

function loadIndexApp({
	search = "",
	hash = "",
	storage = {},
	randomValue = 0,
	problems = null,
} = {}) {
	const source = fs.readFileSync(INDEX_HTML_PATH, "utf8");
	const scriptStartTag = "<script>\n      /* ═══ i18n";
	const startIdx = source.indexOf(scriptStartTag);
	assert.ok(startIdx >= 0, "main script block not found");
	const scriptBodyStart = source.indexOf("\n", startIdx) + 1;
	const scriptEndIdx = source.lastIndexOf("</script>");
	assert.ok(scriptEndIdx > scriptBodyStart, "closing script tag not found");
	const script = source.slice(scriptBodyStart, scriptEndIdx);

	const elements = {
		"f-rmin": makeMockElement("f-rmin", "input"),
		"f-rmax": makeMockElement("f-rmax", "input"),
		"f-solved": makeMockElement("f-solved", "input"),
		"f-search": makeMockElement("f-search", "input"),
		"f-sort": makeMockElement("f-sort", "select"),
		"f-status": makeMockElement("f-status", "select"),
		"tag-chips": makeMockElement("tag-chips", "div"),
		"tag-mode-or": makeMockElement("tag-mode-or", "button"),
		"tag-mode-and": makeMockElement("tag-mode-and", "button"),
		"random-btn": makeMockElement("random-btn", "button"),
		"hide-tags-btn": makeMockElement("hide-tags-btn", "button"),
		"rebuild-btn": makeMockElement("rebuild-btn", "button"),
		"progress-bar": makeMockElement("progress-bar", "div"),
		"progress-text": makeMockElement("progress-text", "span"),
		"progress-fill": makeMockElement("progress-fill", "div"),
		"stats-line": makeMockElement("stats-line", "div"),
		"total-line": makeMockElement("total-line", "div"),
		tbody: makeMockElement("tbody", "tbody"),
		pager: makeMockElement("pager", "div"),
		"list-view": makeMockElement("list-view", "div"),
		"detail-view": makeMockElement("detail-view", "div"),
		"detail-title": makeMockElement("detail-title", "div"),
		"detail-meta": makeMockElement("detail-meta", "div"),
		"tab-statement": makeMockElement("tab-statement", "button"),
		"tab-editorial": makeMockElement("tab-editorial", "button"),
		reader: makeMockElement("reader", "div"),
		"lang-btn": makeMockElement("lang-btn", "button"),
	};
	elements["f-sort"].value = DEFAULT_SORT;
	elements["f-status"].value = DEFAULT_STATUS;

	let remoteProblems = problems;
	const store = new Map(Object.entries(storage));
	const historyUrls = [];
	const loc = { pathname: "/", search, hash };
	const context = vm.createContext({
		console,
		URLSearchParams,
		Math: Object.assign(Object.create(Math), { random: () => randomValue }),
		CFDBPracticeFilters: require("../practice_filters.js"),
		CFDBReaderPayload: require("../reader_payload.js"),
		localStorage: {
			getItem: (k) => (store.has(k) ? store.get(k) : null),
			setItem: (k, v) => store.set(k, String(v)),
		},
		location: loc,
		history: {
			replaceState: (_state, _title, url) => {
				historyUrls.push(url);
				const [pathAndSearch, nextHash = ""] = String(url).split("#");
				const qIndex = pathAndSearch.indexOf("?");
				loc.pathname =
					qIndex >= 0 ? pathAndSearch.slice(0, qIndex) : pathAndSearch;
				loc.search = qIndex >= 0 ? pathAndSearch.slice(qIndex) : "";
				loc.hash = nextHash ? "#" + nextHash : "";
			},
			pushState: (_state, _title, url) => {
				historyUrls.push(url);
				if (String(url).startsWith("#")) loc.hash = String(url);
			},
			back: () => {},
		},
		document: {
			title: "",
			documentElement: { dataset: { theme: "gruvbox" } },
			getElementById: (id) => elements[id] || null,
			createElement: (tag) => makeMockElement("", tag),
			querySelectorAll: () => [],
			querySelector: () => null,
		},
		window: {
			addEventListener: () => {},
		},
		fetch: (url) => {
			if (url === "/api/problems" && remoteProblems !== null) {
				return Promise.resolve({ json: async () => remoteProblems });
			}
			if (url === "/api/progress") {
				return Promise.resolve({
					json: async () => ({
						stage: "idle",
						done: 0,
						total: 0,
						fetched: 0,
						cached: 0,
						failed: 0,
					}),
				});
			}
			return new Promise(() => {});
		},
		setTimeout: () => 0,
		clearTimeout: () => {},
	});
	vm.runInContext(script, context, { filename: "index.html" });
	const setAll = (list) => {
		context.__seed = list;
		vm.runInContext("ALL = __seed;", context);
	};
	const setRemoteProblems = (list) => {
		remoteProblems = list;
	};
	return {
		context,
		elements,
		store,
		loc,
		historyUrls,
		setAll,
		setRemoteProblems,
	};
}

test("index.html wires practice_filters.js, controls, id-desc default, and full EN/ZH i18n parity", () => {
	const source = fs.readFileSync(INDEX_HTML_PATH, "utf8");
	assert.match(source, /<script src="\/practice_filters\.js"><\/script>/);
	assert.match(source, /id="random-btn"/);
	assert.match(source, /id="hide-tags-btn"/);
	assert.match(source, /id="f-status"/);
	assert.match(source, /id="tag-mode-or"/);
	assert.match(source, /id="tag-mode-and"/);
	assert.match(source, /<option value="id-desc" selected/);

	const { context } = loadIndexApp();
	const i18n = vm.runInContext("I18N", context);
	for (const attr of [
		"data-i18n",
		"data-i18n-title",
		"data-i18n-ph",
		"data-i18n-opt",
	]) {
		const regex = new RegExp(`${attr}="([^"]+)"`, "g");
		for (const match of source.matchAll(regex)) {
			const key = match[1];
			assert.ok(
				Object.prototype.hasOwnProperty.call(i18n.en, key),
				`missing I18N.en.${key}`,
			);
			assert.ok(
				Object.prototype.hasOwnProperty.call(i18n.zh, key),
				`missing I18N.zh.${key}`,
			);
		}
	}
	assert.deepEqual(Object.keys(i18n.en).sort(), Object.keys(i18n.zh).sort());
});

test("hideTags masks list and detail tags, survives language switch, reveals on click/editorial, and resets on next problem", () => {
	const { context, elements, store, setAll } = loadIndexApp({
		storage: { "cfdb-hide-tags": "1" },
	});
	const probA = {
		id: "2000A",
		contestId: 2000,
		index: "A",
		name: "Alpha",
		rating: 1400,
		solvedCount: 5000,
		tags: ["dp", "trees"],
		hasSolution: false,
		url: "https://codeforces.com/contest/2000/problem/A",
	};
	const probB = {
		id: "2001B",
		contestId: 2001,
		index: "B",
		name: "Beta",
		rating: 1600,
		solvedCount: 3000,
		tags: ["graphs", "binary search"],
		hasSolution: true,
		url: "https://codeforces.com/contest/2001/problem/B",
	};
	setAll([probA, probB]);
	context.apply();

	const listCombined = collectTextAndTitles(elements.tbody);
	assert.equal(listCombined.includes("dp"), false);
	assert.equal(listCombined.includes("graphs"), false);
	assert.equal(elements["hide-tags-btn"].getAttribute("aria-pressed"), "true");

	context.showDetail(probA);
	const maskedMeta = collectTextAndTitles(elements["detail-meta"]);
	assert.equal(maskedMeta.includes("dp"), false);
	assert.equal(maskedMeta.includes("trees"), false);
	const revealBtn = findById(elements["detail-meta"], "reveal-tags-btn");
	assert.ok(revealBtn);

	// Review Focus #1: language toggle must keep unrevealed tags hidden
	context.toggleLang();
	const afterLangMeta = collectTextAndTitles(elements["detail-meta"]);
	assert.equal(afterLangMeta.includes("dp"), false);
	const zhRevealBtn = findById(elements["detail-meta"], "reveal-tags-btn");
	assert.ok(zhRevealBtn);

	// Clicking reveal button shows tags for probA and survives another language toggle
	zhRevealBtn.onclick();
	assert.match(collectText(elements["detail-meta"]), /dp \/ trees/);
	assert.equal(findById(elements["detail-meta"], "reveal-tags-btn"), null);
	context.toggleLang();
	assert.match(collectText(elements["detail-meta"]), /dp \/ trees/);

	// Review Focus #2: opening probB must re-hide tags
	context.showDetail(probB);
	const probBMeta = collectTextAndTitles(elements["detail-meta"]);
	assert.equal(probBMeta.includes("graphs"), false);
	assert.ok(findById(elements["detail-meta"], "reveal-tags-btn"));

	// Switching to editorial reveals probB tags automatically; returning to statement re-hides them while unrevealed
	context.switchTab("editorial");
	assert.match(collectText(elements["detail-meta"]), /graphs \/ binary search/);
	context.switchTab("statement");
	assert.equal(collectTextAndTitles(elements["detail-meta"]).includes("graphs"), false);
	assert.ok(findById(elements["detail-meta"], "reveal-tags-btn"));

	// Empty tags with hideTags: masked initially, clean reveal without trailing separator
	const probEmpty = {
		id: "2002C",
		contestId: 2002,
		index: "C",
		name: "Gamma",
		rating: 1200,
		solvedCount: 900,
		tags: [],
		hasSolution: false,
		url: "https://codeforces.com/contest/2002/problem/C",
	};
	context.showDetail(probEmpty);
	const emptyRevealBtn = findById(elements["detail-meta"], "reveal-tags-btn");
	assert.ok(emptyRevealBtn);
	emptyRevealBtn.onclick();
	assert.equal(findById(elements["detail-meta"], "reveal-tags-btn"), null);
	assert.equal(collectText(elements["detail-meta"]).trim().endsWith("·"), false);

	// Toggling hideTags in detail view updates both detail header and list rows for showList()
	context.toggleHideTags();
	assert.equal(store.get("cfdb-hide-tags"), "0");
	assert.equal(elements["hide-tags-btn"].getAttribute("aria-pressed"), "false");
	context.showList();
	assert.match(collectText(elements.tbody), /graphs/);

	context.showDetail(probA);
	context.toggleHideTags();
	assert.equal(store.get("cfdb-hide-tags"), "1");
	context.showList();
	assert.equal(collectTextAndTitles(elements.tbody).includes("graphs"), false);
	assert.equal(collectTextAndTitles(elements.tbody).includes("dp"), false);
});

test("URL state, stats solved count, resetFilters, and random pick work end to end", () => {
	const { context, elements, loc, setAll } = loadIndexApp({
		search: "?status=unsolved&tagMode=and&tags=dp,trees&sort=id-asc",
		storage: { "cfdb-hide-tags": "1" },
		randomValue: 0,
	});
	const problems = [
		{
			id: "1900A",
			contestId: 1900,
			index: "A",
			name: "Solved DP Tree",
			rating: 1500,
			solvedCount: 1000,
			tags: ["dp", "trees"],
			hasSolution: true,
			url: "https://codeforces.com/contest/1900/problem/A",
		},
		{
			id: "1900B",
			contestId: 1900,
			index: "B",
			name: "Unsolved DP Tree",
			rating: 1600,
			solvedCount: 800,
			tags: ["dp", "trees"],
			hasSolution: false,
			url: "https://codeforces.com/contest/1900/problem/B",
		},
		{
			id: "1900C",
			contestId: 1900,
			index: "C",
			name: "Unsolved DP Only",
			rating: 1400,
			solvedCount: 900,
			tags: ["dp"],
			hasSolution: false,
			url: "https://codeforces.com/contest/1900/problem/C",
		},
	];
	setAll(problems);
	context.restoreState();
	context.apply();

	assert.equal(elements["f-status"].value, "unsolved");
	assert.equal(elements["f-sort"].value, "id-asc");
	assert.equal(elements["tag-mode-and"].getAttribute("aria-pressed"), "true");
	assert.equal(vm.runInContext("FILTERED.length", context), 1);
	assert.equal(vm.runInContext("FILTERED[0].id", context), "1900B");
	assert.match(collectText(elements["stats-line"]), /1/);
	assert.match(collectText(elements["stats-line"]), /0 solved/);
	assert.equal(elements["random-btn"].disabled, false);

	// resetFilters resets status, tagMode, sort, tags, URL, but preserves hideTags
	context.resetFilters();
	assert.equal(elements["f-status"].value, "all");
	assert.equal(elements["f-sort"].value, "id-desc");
	assert.equal(elements["tag-mode-or"].getAttribute("aria-pressed"), "true");
	assert.equal(loc.search, "");
	assert.equal(vm.runInContext("hideTags", context), true);
	assert.equal(vm.runInContext("FILTERED.length", context), 3);
	assert.match(collectText(elements["stats-line"]), /1 solved/);

	// Random pick prefers unsolved when status === "all"
	context.openRandomProblem();
	assert.equal(vm.runInContext("currentProblem.hasSolution", context), false);

	// Random button disables when filtered list is empty
	elements["f-search"].value = "no-such-problem-xyz";
	context.apply();
	assert.equal(elements["random-btn"].disabled, true);
});

test("startup bindings, direct hash boot, status change event, pagination, refreshData, and random fallbacks", async () => {
	const seeded = Array.from({ length: 55 }, (_, i) => ({
		id: `${2100 + i}A`,
		contestId: 2100 + i,
		index: "A",
		name: `Problem ${i}`,
		rating: 1200 + (i % 5) * 100,
		solvedCount: 100 + i,
		tags: i % 2 === 0 ? ["dp", "trees"] : ["dp"],
		hasSolution: i === 0,
		url: `https://codeforces.com/contest/${2100 + i}/problem/A`,
	}));

	// Startup disables Random before /api/problems resolves
	const pendingApp = loadIndexApp();
	assert.equal(pendingApp.elements["random-btn"].disabled, true);

	// Direct #/problem/ hash boot with cfdb-hide-tags=1 keeps tags masked and restores clamped page
	const app = loadIndexApp({
		search: "?page=99",
		hash: "#/problem/2100A",
		storage: { "cfdb-hide-tags": "1" },
		problems: seeded,
		randomValue: 0,
	});
	await new Promise((r) => setImmediate(r));
	await new Promise((r) => setImmediate(r));

	assert.equal(vm.runInContext("currentProblem.id", app.context), "2100A");
	assert.equal(
		collectTextAndTitles(app.elements["detail-meta"]).includes("dp"),
		false,
	);
	assert.ok(findById(app.elements["detail-meta"], "reveal-tags-btn"));
	assert.equal(vm.runInContext("page", app.context), 2);

	// Back to list, dispatch real #f-status change listener + setTagMode + go() URL updates
	app.context.showList();
	app.elements["f-status"].value = "solved";
	app.elements["f-status"].dispatch("change");
	assert.equal(vm.runInContext("FILTERED.length", app.context), 1);
	assert.equal(app.loc.search, "?status=solved");
	// Random pick with status === "solved" opens the solved problem
	app.context.openRandomProblem();
	assert.equal(vm.runInContext("currentProblem.id", app.context), "2100A");

	// Reset back to all, switch tagMode to AND and page 2
	app.context.showList();
	app.context.resetFilters();
	app.context.setTagMode("and");
	assert.equal(app.loc.search, "?tagMode=and");
	app.context.go(2);
	assert.equal(app.loc.search, "?tagMode=and&page=2");

	// refreshData preserves filters/page and recomputes solved count
	const updated = seeded.map((p, idx) =>
		idx < 3 ? { ...p, hasSolution: true } : p,
	);
	app.setRemoteProblems(updated);
	await app.context.refreshData();
	assert.equal(vm.runInContext("page", app.context), 2);
	assert.match(collectText(app.elements["stats-line"]), /3 solved/);

	// Random pick falls back cleanly when all filtered problems are solved, and is no-op when empty
	const allSolved = updated.slice(0, 3);
	app.setAll(allSolved);
	app.context.apply();
	app.context.openRandomProblem();
	assert.equal(vm.runInContext("currentProblem.hasSolution", app.context), true);

	app.context.showList();
	app.elements["f-search"].value = "no-match-anywhere";
	app.context.apply();
	app.context.openRandomProblem();
	assert.equal(vm.runInContext("currentProblem", app.context), null);
});
