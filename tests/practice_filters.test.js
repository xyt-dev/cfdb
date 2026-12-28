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
