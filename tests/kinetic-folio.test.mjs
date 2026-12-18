import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import {
	decodePrint,
	fingerprint,
	printPoint,
} from "../src/components/kinetic/fingerprint.ts";

const site = new URL("../dist/kinetic/", import.meta.url);
const page = (path = "") =>
	readFile(new URL(`${path}index.html`, site), "utf8");

test("each publication keeps the same closed engraving on every path to its detail", async () => {
	const index = await page("publications/");
	const home = await page();
	const prints = new Map();
	for (const [, path, code] of index.matchAll(
		/<a href="\/kinetic\/(publications\/[^/]+\/)" data-print="([^"]+)"/g,
	)) {
		const detail = await page(path);
		assert.ok(detail.includes(`class="plate" data-print="${code}"`), path);
		const shape = decodePrint(code);
		for (const u of [0, 1, 2, 3, 4, 5]) {
			const start = printPoint(shape, 0, u);
			const end = printPoint(shape, Math.PI * 2, u);
			assert.ok(
				Math.hypot(start.x - end.x, start.y - end.y, start.z - end.z) < 1e-8,
				path,
			);
		}
		prints.set(path, code);
	}
	const files = await readdir(
		new URL("../src/content/publications/", import.meta.url),
	);
	assert.equal(prints.size, files.filter((f) => /\.mdx?$/.test(f)).length);
	assert.equal(new Set(prints.values()).size, prints.size);
	const selected = [
		...home.matchAll(
			/<a class="paper" href="\/kinetic\/(publications\/[^/]+\/)"[^>]+?data-print="([^"]+)"/g,
		),
	];
	assert.ok(selected.length > 0);
	for (const [, path, code] of selected)
		assert.equal(code, prints.get(path), path);
	const first = prints
		.get("publications/online-convex-optimization-hard-constraints/")
		.split("-");
	const second = prints
		.get("publications/enhancing-safety-rlhf-rectified-policy-optimization/")
		.split("-");
	assert.equal(first[0], second[0]);
	assert.notEqual(first[1], second[1]);
});

test("inserting and reordering unrelated work cannot change an existing paper's plate", () => {
	const a = { id: "one", data: { year: 2022, homepageCategory: "theory" } };
	const b = { id: "two", data: { year: 2025, lineage: { sourceId: "one" } } };
	const c = { id: "three", data: { year: 2026 } };
	for (const item of [a, b])
		assert.equal(fingerprint(item, [a, b]), fingerprint(item, [c, b, a]));
});

test("the Kinetic edition keeps the full collection and only crosses editions on request", async () => {
	const home = await page();
	assert.match(
		home,
		/data-field-log-entry="paper-[^"]+"[\s\S]*?href="\/kinetic\/publications\//,
	);
	const pages = new Map([["/kinetic/", home]]);
	for (const section of ["publications", "projects"]) {
		const index = await page(`${section}/`);
		const dir = new URL(`../src/content/${section}/`, import.meta.url);
		const files = (await readdir(dir)).filter((name) => /\.mdx?$/.test(name));
		pages.set(`/kinetic/${section}/`, index);
		for (const file of files) {
			const slug = file.replace(/\.mdx?$/, "");
			const path = `${section}/${slug}/`;
			assert.ok(index.includes(`href="/kinetic/${path}"`), path);
			pages.set(`/kinetic/${path}`, await page(path));
		}
	}
	for (const [path, html] of pages) {
		const slug = path.slice("/kinetic".length);
		const targetAtlas = slug === "/" ? "/atlas/" : slug;
		assert.doesNotMatch(html, /name="robots" content="noindex"/, path);
		assert.ok(
			html.includes(`rel="canonical" href="https://ghqqqq.github.io${slug}"`),
			path,
		);
		assert.ok(
			html.includes(`href="${targetAtlas}" data-switch-edition="atlas"`),
			path,
		);
		const twin = await page(".." + targetAtlas);
		assert.ok(
			twin.includes(`href="${path}" data-switch-edition="kinetic"`),
			targetAtlas,
		);
		assert.match(html, /class="robin-logo"/, path);
		assert.match(html, /class="manuscript-layer"/, path);
		assert.equal(
			/<div class="art" data-model\b/.test(html),
			path === "/kinetic/",
			path,
		);
		for (const [tag, href] of html.matchAll(
			/<a\s[^>]*?href="([^"]+)"[^>]*>/g,
		)) {
			if (tag.includes('data-switch-edition="atlas"')) continue;
			if (tag.includes('data-switch-edition="paper"')) {
				const paper = slug === "/projects/" ? "/paper/#projects" : "/paper" + slug;
				assert.equal(href,paper,path);
				continue;
			}
			const url = new URL(href, `https://local.test${path}`);
			if (
				url.origin !== "https://local.test" ||
				url.pathname.startsWith("/_astro/")
			)
				continue;
			const target = pages.get(url.pathname);
			assert.ok(target, `${path} goes outside the edition: ${href}`);
			if (url.hash)
				assert.ok(
					target.includes(`id="${url.hash.slice(1)}"`),
					`${path} → ${href}`,
				);
		}
	}
});

test("paper details retain the original source and the two-way idea lineage", async () => {
	const idea = await page(
		"publications/ideatrail-full-process-agent-trajectories-for-scientific-ideation/",
	);
	assert.ok(
		idea.includes("1,170 multi-turn") &&
			idea.includes("https://arxiv.org/abs/2607.10144"),
	);
	const source = "publications/online-convex-optimization-hard-constraints/";
	const followup =
		"publications/enhancing-safety-rlhf-rectified-policy-optimization/";
	assert.ok((await page(followup)).includes(`href="/kinetic/${source}"`));
	assert.ok((await page(source)).includes(`href="/kinetic/${followup}"`));
});

test("project pages keep the illustrated manual and all examples", async () => {
	const manual = await page("projects/codex-overleaf-link/");
	for (const anchor of [
		"overview",
		"plates",
		"mechanism",
		"installation",
		"releases",
	]) {
		assert.ok(manual.includes(`id="${anchor}"`));
	}
	assert.match(manual, /data-release-ledger/);
	const block = await page("projects/block/");
	assert.equal((block.match(/class="project-result-image"/g) ?? []).length, 6);
});
