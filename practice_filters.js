((root, factory) => {
	const api = factory();
	if (typeof module === "object" && module.exports) module.exports = api;
	else root.CFDBPracticeFilters = api;
})(typeof globalThis === "undefined" ? this : globalThis, () => {
	const DEFAULT_SORT = "id-desc";
	const DEFAULT_STATUS = "all";
	const DEFAULT_TAG_MODE = "or";

	const VALID_SORTS = new Set([
		"rating-desc",
		"rating-asc",
		"solved-desc",
		"solved-asc",
		"id-asc",
		"id-desc",
		"name-asc",
	]);
	const VALID_STATUSES = new Set(["all", "unsolved", "solved"]);
	const VALID_TAG_MODES = new Set(["or", "and"]);

	const COMPARATORS = {
		"rating-desc": (a, b) => (b.rating || -1) - (a.rating || -1),
		"rating-asc": (a, b) => (a.rating || 99999) - (b.rating || 99999),
		"solved-desc": (a, b) => (b.solvedCount || 0) - (a.solvedCount || 0),
		"solved-asc": (a, b) => (a.solvedCount || 0) - (b.solvedCount || 0),
		"id-asc": (a, b) =>
			a.contestId - b.contestId ||
			String(a.index || "").localeCompare(String(b.index || "")),
		"id-desc": (a, b) =>
			b.contestId - a.contestId ||
			String(a.index || "").localeCompare(String(b.index || "")),
		"name-asc": (a, b) =>
			String(a.name || "").localeCompare(String(b.name || "")),
	};

	function normalizeTags(value) {
		let rawList = [];
		if (Array.isArray(value)) {
			rawList = value;
		} else if (typeof value === "string") {
			rawList = value ? value.split(",") : [];
		} else if (value && typeof value[Symbol.iterator] === "function") {
			rawList = Array.from(value);
		}
		const seen = new Set();
		const out = [];
		for (const item of rawList) {
			if (typeof item !== "string") continue;
			const tag = item.trim();
			if (!tag || seen.has(tag)) continue;
			seen.add(tag);
			out.push(tag);
		}
		return out;
	}

	function normalizeFilterState(raw) {
		const source = raw && typeof raw === "object" ? raw : {};
		const parsedPage = parseInt(source.page, 10);
		return {
			rmin: source.rmin == null ? "" : String(source.rmin),
			rmax: source.rmax == null ? "" : String(source.rmax),
			solved: source.solved == null ? "" : String(source.solved),
			search: source.search == null ? "" : String(source.search),
			sort: VALID_SORTS.has(source.sort) ? source.sort : DEFAULT_SORT,
			status: VALID_STATUSES.has(source.status) ? source.status : DEFAULT_STATUS,
			tagMode: VALID_TAG_MODES.has(source.tagMode)
				? source.tagMode
				: DEFAULT_TAG_MODE,
			tags: normalizeTags(source.tags),
			page: Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1,
		};
	}

	function parseFilterParams(searchString) {
		const params = new URLSearchParams(
			typeof searchString === "string" ? searchString : "",
		);
		return normalizeFilterState({
			rmin: params.get("rmin") || "",
			rmax: params.get("rmax") || "",
			solved: params.get("solved") || "",
			search: params.get("search") || "",
			sort: params.get("sort") || DEFAULT_SORT,
			status: params.get("status") || DEFAULT_STATUS,
			tagMode: params.get("tagMode") || DEFAULT_TAG_MODE,
			tags: params.get("tags") || "",
			page: params.get("page") || 1,
		});
	}

	function serializeFilterParams(state) {
		const s = normalizeFilterState(state);
		const params = new URLSearchParams();
		if (s.rmin) params.set("rmin", s.rmin);
		if (s.rmax) params.set("rmax", s.rmax);
		if (s.solved) params.set("solved", s.solved);
		if (s.search) params.set("search", s.search);
		if (s.sort !== DEFAULT_SORT) params.set("sort", s.sort);
		if (s.status !== DEFAULT_STATUS) params.set("status", s.status);
		if (s.tagMode !== DEFAULT_TAG_MODE) params.set("tagMode", s.tagMode);
		if (s.tags.length) params.set("tags", s.tags.join(","));
		if (s.page > 1) params.set("page", String(s.page));
		return params.toString();
	}

	function filterAndSortProblems(problems, state) {
		const list = Array.isArray(problems) ? problems : [];
		const s = normalizeFilterState(state);
		const parsedRmin = parseInt(s.rmin, 10);
		const parsedRmax = parseInt(s.rmax, 10);
		const parsedSolved = parseInt(s.solved, 10);
		const rmin = Number.isNaN(parsedRmin) ? 0 : parsedRmin;
		const rmax = Number.isNaN(parsedRmax) ? 99999 : parsedRmax;
		const solved = Number.isNaN(parsedSolved) ? 0 : parsedSolved;
		const q = s.search.trim().toLowerCase();
		const tagSet = s.tags.length ? new Set(s.tags) : null;

		const items = [];
		let solvedCount = 0;

		for (let i = 0; i < list.length; i += 1) {
			const p = list[i];
			if (p.rating && (p.rating < rmin || p.rating > rmax)) continue;
			if (!p.rating && rmin > 0) continue;
			if ((p.solvedCount || 0) < solved) continue;
			if (s.status === "solved" && !p.hasSolution) continue;
			if (s.status === "unsolved" && p.hasSolution) continue;
			if (tagSet) {
				const ptags = Array.isArray(p.tags) ? p.tags : [];
				if (s.tagMode === "and") {
					if (ptags.length < tagSet.size) continue;
					const pTagSet = new Set(ptags);
					let allMatch = true;
					for (const tag of tagSet) {
						if (!pTagSet.has(tag)) {
							allMatch = false;
							break;
						}
					}
					if (!allMatch) continue;
				} else if (!ptags.some((tag) => tagSet.has(tag))) {
					continue;
				}
			}
			if (q) {
				const name = typeof p.name === "string" ? p.name.toLowerCase() : "";
				const id = typeof p.id === "string" ? p.id.toLowerCase() : "";
				if (!(name.includes(q) || id.includes(q))) continue;
			}
			if (p.hasSolution) solvedCount += 1;
			items.push(p);
		}

		items.sort(COMPARATORS[s.sort]);
		return { items, solvedCount };
	}

	function pickRandomProblem(items, options) {
		if (!Array.isArray(items) || !items.length) return null;
		const opts = options && typeof options === "object" ? options : {};
		const rng = typeof opts.rng === "function" ? opts.rng : Math.random;
		let pool = items;
		if (opts.preferUnsolved) {
			const unsolved = items.filter((p) => !p.hasSolution);
			if (unsolved.length) pool = unsolved;
		}
		const raw = Number(rng());
		const bounded = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 1) : 0;
		const index = Math.min(
			pool.length - 1,
			Math.floor(bounded * pool.length),
		);
		return pool[index];
	}

	function shouldShowProblemTags(options) {
		const opts = options && typeof options === "object" ? options : {};
		if (!opts.hideTags) return true;
		return Boolean(opts.revealedForCurrent) || opts.currentTab === "editorial";
	}

	return {
		DEFAULT_SORT,
		DEFAULT_STATUS,
		DEFAULT_TAG_MODE,
		normalizeFilterState,
		parseFilterParams,
		serializeFilterParams,
		filterAndSortProblems,
		pickRandomProblem,
		shouldShowProblemTags,
	};
});
