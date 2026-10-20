import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { syncAssets } from "../scripts/sync-codex-overleaf-assets.mjs";
import {
	compareVersions,
	loadGitHubProject,
	releaseLedger,
	summarizeProject,
} from "../src/lib/projects/github.mjs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const snapshots = JSON.parse(await read("src/data/project-github.json"));
const snapshot = snapshots["Ghqqqq/codex-overleaf-link"];
const repository = "Ghqqqq/codex-overleaf-link";
const reply = (data, ok = true) => ({ ok, json: async () => data });
const apiRelease = (tag, date, prerelease = false) => ({
	tag_name: tag,
	published_at: `${date}T00:00:00Z`,
	prerelease,
	draft: false,
});

test("project catalogue is generated, ruled, linked, and has dated stars", async () => {
	const html = await read("dist/projects/index.html");
	for (const text of [
		"No.",
		"Project / plate",
		"What it is",
		"Status / latest",
		"Since",
		"Links",
		"Codex Overleaf Link",
		"BLOCK",
		"As of",
	])
		assert.ok(html.includes(text), text);
	assert.equal((html.match(/class="fm-catalogue-row"/g) ?? []).length, 2);
	assert.equal(
		(html.match(/class="fm-thumbnail(?: fm-thumbnail--figure)?"/g) ?? [])
			.length,
		2,
	);
	for (const id of ["codex-overleaf-link", "block"])
		assert.ok(html.includes(`href="/projects/${id}"`));
	assert.match(html, /datetime="2026-03"/);
	assert.doesNotMatch(
		html,
		/[?&]variant=|data-variant=|prototype-projects|project-placeholder/,
	);
});

test("both projects use the shared specification and preserve the site manuscript and navigation", async () => {
	for (const id of ["codex-overleaf-link", "block"]) {
		const html = await read(`dist/projects/${id}/index.html`);
		for (const text of [
			"fm-title-block",
			"fm-tagline",
			"fm-summary",
			"fm-specification",
			"<dl",
			"Project resources",
			"manuscript-layer",
			"site-nav-atlas",
			"site-footer",
			"Back to the catalogue",
		])
			assert.ok(html.includes(text), `${id}: ${text}`);
		assert.doesNotMatch(html, /toc-card|image-glow|overview-list|glow-icon/);
	}
	const block = await read("dist/projects/block/index.html");
	for (const fact of [
		"2603.03964",
		"https://huggingface.co/AliceKJ/BLOCKv0.5",
		"March 2026",
	])
		assert.ok(block.includes(fact));
	assert.equal((block.match(/class="project-result-card"/g) ?? []).length, 3);
	const publication = await read("src/pages/publications/[publication].astro");
	assert.match(publication, /styles\/article.css/);
	assert.doesNotMatch(publication, /project-manual/);
});

test("manual renders twelve responsive image plates, notes, modes, accessible diagrams and Copy markup", async () => {
	const html = await read("dist/projects/codex-overleaf-link/index.html");
	const manifest = JSON.parse(
		await read("src/data/codex-overleaf-screenshots.json"),
	);
	assert.equal(manifest.files.length, 12);
	assert.equal((html.match(/class="fm-plate fm-plate--/g) ?? []).length, 12);
	assert.equal((html.match(/Open full-size image:/g) ?? []).length, 12);
	for (const file of manifest.files)
		assert.ok(html.includes(file.replace(".png", ".")), file);
	assert.match(html, /srcset="[^"]+3456w/);
	assert.match(html, /Screenshots from 2\.6\.0/);
	assert.match(html, /Field notes/);
	assert.match(html, /Experimental/);
	for (const mode of ["Ask", "Auto", "Auto + Track"])
		assert.ok(html.includes(mode));
	assert.equal((html.match(/class="fm-schematic-node"/g) ?? []).length, 14);
	assert.equal((html.match(/class="fm-schematic-edge"/g) ?? []).length, 14);
	for (const label of [
		"Native Messaging over stdio",
		"JSON-RPC over stdio",
		"reads and edits",
	])
		assert.ok(html.includes(label));
	assert.match(html, /<button[^>]+data-copy-command[^>]*>Copy<\/button>/);
	assert.match(html, /role="status" aria-live="polite"/);
	assert.ok(
		html.includes(
			"npm exec --yes codex-overleaf-link@latest -- install-managed",
		),
	);
});

test("committed snapshot produces the complete stable ledger; offline build renders its records", async () => {
	const data = summarizeProject(snapshot);
	assert.equal(data.stars, 95);
	assert.equal(data.asOf, "2026-10-20");
	assert.equal(data.releases.length, 109);
	assert.equal(data.latestStable.tag, "v2.5.1");
	assert.equal(data.preRelease.tag, "v2.6.0-rc.1");
	assert.equal(data.firstRelease.tag, "v0.1.1");
	const ledger = releaseLedger(data.releases);
	assert.equal(
		ledger.groups.reduce((sum, group) => sum + group.count, 0),
		87,
	);
	assert.equal(ledger.months.size, 6);
	assert.equal(ledger.groups.at(-1).latest, "v2.5.1");
	const html = await read("dist/projects/codex-overleaf-link/index.html");
	assert.match(html, /data-release-ledger/);
	assert.match(html, /Stable releases, grouped by minor version/);
	if (process.env.PROJECTS_GITHUB_OFFLINE === "1")
		assert.match(html, /data-source="snapshot"/);
	if (html.includes('data-source="snapshot"')) {
		assert.match(html, /109<\/span>/);
		assert.match(html, /87 stable/);
		assert.match(html, /22 pre-releases/);
		for (const group of ledger.groups) {
			assert.ok(html.includes(`>${group.minor}</th>`));
			assert.ok(html.includes(`/releases/tag/${group.latest}`));
			assert.ok(html.includes(`datetime="${group.first}"`));
		}
		assert.match(html, /Screenshots from 2\.6\.0 \(pre-release\)/);
	}
});

test("GitHub loader paginates, authenticates, excludes drafts, and uses the live observation date", async () => {
	const calls = [];
	const firstPage = Array.from({ length: 100 }, (_, index) =>
		apiRelease(`v1.0.${index}`, "2026-09-01"),
	);
	const data = await loadGitHubProject(repository, snapshot, {
		offline: false,
		token: "fixture-token",
		now: () => new Date("2026-10-21T01:00:00Z"),
		fetchImpl: async (url, options) => {
			calls.push(url);
			assert.equal(options.headers.Authorization, "Bearer fixture-token");
			assert.ok(options.signal instanceof AbortSignal);
			if (!url.includes("/releases?")) return reply({ stargazers_count: 101 });
			if (url.endsWith("page=1")) return reply(firstPage);
			return reply([
				apiRelease("v2.6.0", "2026-10-20"),
				apiRelease("v2.7.0-rc.1", "2026-10-21", true),
				{ draft: true },
			]);
		},
	});
	assert.equal(calls.length, 3);
	assert.equal(data.source, "live");
	assert.equal(data.stars, 101);
	assert.equal(data.asOf, "2026-10-21");
	assert.equal(data.releases.length, 102);
	assert.equal(data.latestStable.tag, "v2.6.0");
	assert.equal(data.preRelease.tag, "v2.7.0-rc.1");
});

test("all GitHub failures return the complete snapshot, including a later page and stalled response body", async () => {
	const failures = [
		async () => {
			throw new Error("offline");
		},
		async () => reply({}, false),
		async () => reply({ stargazers_count: "invalid" }),
		async (url) =>
			url.includes("releases") ? reply([{}]) : reply({ stargazers_count: 999 }),
		async (url) => {
			if (!url.includes("releases")) return reply({ stargazers_count: 999 });
			if (url.endsWith("page=1"))
				return reply(
					Array.from({ length: 100 }, (_, i) =>
						apiRelease(`v1.0.${i}`, "2026-01-01"),
					),
				);
			throw new Error("later page failed");
		},
		async () => ({ ok: true, json: () => new Promise(() => {}) }),
	];
	for (const fetchImpl of failures) {
		const result = await loadGitHubProject(repository, snapshot, {
			fetchImpl,
			timeoutMs: 20,
			offline: false,
		});
		assert.deepEqual(result, summarizeProject(snapshot));
	}
	let called = false;
	const result = await loadGitHubProject(repository, snapshot, {
		offline: true,
		fetchImpl: () => {
			called = true;
		},
	});
	assert.equal(called, false);
	assert.equal(result.source, "snapshot");
});

test("release ordering and screenshot version comparisons handle stable, prerelease and numeric versions", () => {
	assert.ok(compareVersions("2.10.0", "v2.9.9") > 0);
	assert.ok(compareVersions("2.6.0", "v2.6.0-rc.1") > 0);
	assert.ok(compareVersions("2.6.0-rc.10", "2.6.0-rc.2") > 0);
	assert.equal(compareVersions("2.6.0", "v2.6.0"), 0);
	const data = summarizeProject({
		stars: 1,
		asOf: "2026-10-21",
		releases: [
			{ tag: "v2.6.0", date: "2026-10-20", prerelease: false },
			{ tag: "v2.6.0-rc.1", date: "2026-10-21", prerelease: true },
		],
	});
	assert.equal(data.preRelease, undefined);
});

test("asset sync picks the highest semantic version and copies only @2x PNGs without renaming content", async () => {
	const root = await mkdtemp(join(tmpdir(), "project-assets-"));
	try {
		for (const version of ["2.9.0", "2.10.0", "2.10.0-rc.1", "not-a-version"]) {
			const folder = join(root, "repo/assets/readme", version);
			await mkdir(folder, { recursive: true });
			await writeFile(join(folder, "overview@2x.png"), version);
			await writeFile(join(folder, "ignore.png"), "ignored");
		}
		const manifest = await syncAssets(join(root, "repo"), join(root, "site"));
		assert.deepEqual(manifest, { version: "2.10.0", files: ["overview.png"] });
		assert.equal(
			await readFile(
				join(root, "site/src/content/assets/codex-overleaf/overview.png"),
				"utf8",
			),
			"2.10.0",
		);
		assert.deepEqual(
			JSON.parse(
				await readFile(
					join(root, "site/src/data/codex-overleaf-screenshots.json"),
					"utf8",
				),
			),
			manifest,
		);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
