/** Build-time GitHub data. No Astro dependency: fetch, clock and snapshot are injectable. */
export function compareVersions(left, right) {
	const parse = (value) => {
		const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?(?:\+[\w.-]+)?$/.exec(
			value,
		);
		return match
			? { core: match.slice(1, 4).map(Number), pre: match[4]?.split(".") }
			: null;
	};
	const a = parse(left);
	const b = parse(right);
	if (!a || !b) return 0;
	for (let index = 0; index < 3; index++) {
		if (a.core[index] !== b.core[index]) return a.core[index] - b.core[index];
	}
	if (!a.pre || !b.pre) return a.pre ? -1 : b.pre ? 1 : 0;
	for (let index = 0; index < Math.max(a.pre.length, b.pre.length); index++) {
		const x = a.pre[index];
		const y = b.pre[index];
		if (x === y) continue;
		if (x === undefined) return -1;
		if (y === undefined) return 1;
		const xn = /^\d+$/.test(x);
		const yn = /^\d+$/.test(y);
		if (xn && yn) return Number(x) - Number(y);
		if (xn !== yn) return xn ? -1 : 1;
		return x.localeCompare(y);
	}
	return 0;
}

export function summarizeProject(snapshot, source = "snapshot") {
	const releases = [...snapshot.releases].sort(
		(a, b) => a.date.localeCompare(b.date) || compareVersions(a.tag, b.tag),
	);
	const stable = releases.filter((release) => !release.prerelease);
	const latestStable = stable.at(-1);
	const candidate = releases.filter((release) => release.prerelease).at(-1);
	const preRelease =
		candidate &&
		(!latestStable ||
			(candidate.date >= latestStable.date &&
				compareVersions(candidate.tag, latestStable.tag) > 0))
			? candidate
			: undefined;
	return {
		...snapshot,
		source,
		releases,
		latestStable,
		preRelease,
		firstRelease: releases[0],
	};
}

export function releaseLedger(releases) {
	const groups = new Map();
	const months = new Map();
	for (const release of [...releases].sort(
		(a, b) => a.date.localeCompare(b.date) || compareVersions(a.tag, b.tag),
	)) {
		if (release.prerelease) continue;
		const minor = release.tag
			.replace(/^v/, "")
			.split(".")
			.slice(0, 2)
			.join(".");
		const group = groups.get(minor) ?? {
			minor,
			first: release.date,
			count: 0,
			latest: release.tag,
		};
		group.count++;
		if (compareVersions(release.tag, group.latest) > 0)
			group.latest = release.tag;
		groups.set(minor, group);
		const month = release.date.slice(0, 7);
		months.set(month, (months.get(month) ?? 0) + 1);
	}
	return { groups: [...groups.values()], months };
}

/** One deadline covers metadata, all release pages, and response bodies. Any failure discards partial data. */
export async function loadGitHubProject(
	repository,
	snapshot,
	{
		fetchImpl = globalThis.fetch,
		token = process.env.GITHUB_TOKEN,
		offline = process.env.PROJECTS_GITHUB_OFFLINE === "1",
		timeoutMs = 5000,
		now = () => new Date(),
	} = {},
) {
	const fallback = () => summarizeProject(snapshot);
	if (offline) return fallback();
	const controller = new AbortController();
	let timer;
	try {
		const deadline = new Promise((_, reject) => {
			timer = setTimeout(() => {
				controller.abort();
				reject(new Error("GitHub deadline exceeded"));
			}, timeoutMs);
		});
		const live = async () => {
			if (!/^[\w.-]+\/[\w.-]+$/.test(repository))
				throw new Error("Invalid repository");
			const headers = {
				Accept: "application/vnd.github+json",
				"X-GitHub-Api-Version": "2022-11-28",
			};
			if (token) headers.Authorization = `Bearer ${token}`;
			const request = async (path) => {
				const response = await fetchImpl(
					`https://api.github.com/repos/${repository}${path}`,
					{ headers, signal: controller.signal },
				);
				if (!response.ok) throw new Error("GitHub request failed");
				return response.json();
			};
			const repo = await request("");
			if (
				!Number.isSafeInteger(repo.stargazers_count) ||
				repo.stargazers_count < 0
			)
				throw new Error("Invalid stars");
			const releases = [];
			const seen = new Set();
			for (let page = 1; ; page++) {
				if (page > 50 || controller.signal.aborted)
					throw new Error("Incomplete release list");
				const entries = await request(`/releases?per_page=100&page=${page}`);
				if (!Array.isArray(entries)) throw new Error("Invalid releases");
				for (const entry of entries) {
					if (entry.draft) continue;
					if (
						typeof entry.tag_name !== "string" ||
						!entry.tag_name ||
						typeof entry.prerelease !== "boolean" ||
						typeof entry.published_at !== "string" ||
						!Number.isFinite(Date.parse(entry.published_at))
					)
						throw new Error("Invalid release");
					if (seen.has(entry.tag_name)) continue;
					seen.add(entry.tag_name);
					releases.push({
						tag: entry.tag_name,
						date: entry.published_at.slice(0, 10),
						prerelease: entry.prerelease,
					});
				}
				if (entries.length < 100) break;
			}
			return summarizeProject(
				{
					stars: repo.stargazers_count,
					asOf: now().toISOString().slice(0, 10),
					releases,
				},
				"live",
			);
		};
		return await Promise.race([live(), deadline]);
	} catch {
		return fallback();
	} finally {
		clearTimeout(timer);
		controller.abort();
	}
}
