import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../dist/${path}index.html`, import.meta.url), "utf8");
const home = await read("paper/");
const archive = await read("paper/publications/");
const atlas = await read("atlas/");
const data = JSON.parse(atlas.match(/<script[^>]*id="atlas-paper-data"[^>]*>([\s\S]*?)<\/script>/)[1]);
const entries = (html) => new Map(Array.from(
	html.matchAll(/<li value="(\d+)" id="ref-([^"]+)"/g),
	([, number, id]) => [id, Number(number)],
));

test("the default homepage serves the static Paper profile without a redirect or a 3D scene", async () => {
	const root = await read("");
	assert.match(root, /data-edition="paper"/);
	assert.equal(root.match(/<main>[\s\S]+?<\/main>/)?.[0], home.match(/<main>[\s\S]+?<\/main>/)?.[0]);
	assert.match(root, /href="\/kinetic\/" data-switch-edition="kinetic"/);
	assert.match(root, /href="\/atlas\/" data-switch-edition="atlas"/);
	assert.doesNotMatch(root, /http-equiv="refresh"|data-atlas-world|data-model\b|data-bridge=|robin-logo|<canvas/);
	assert.match(root, /rel="canonical" href="https:\/\/ghqqqq\.github\.io\/"/);
});

test("Paper is a separate edition with static contact, content, and links to the two existing editions", async () => {
	assert.match(home, /data-edition="paper"/);
	assert.match(home, /href="\/kinetic\/"/);
	assert.match(home, /href="\/atlas\/"/);
	assert.match(home, /href="https:\/\/liuxincell.github.io\/"/);
	assert.match(home, /href="https:\/\/junwei-pan.github.io\/"/);
	assert.match(home, /href="mailto:guohq@shanghaitech.edu.cn"/);
	assert.doesNotMatch(home, /data-atlas-world|data-model\b|data-bridge=|data-ms-depth|robin-logo|robin-view|profile-bird-original|<canvas/);
	assert.match(home, /rel="icon" href="\/favicon-bird.png"/);
	assert.match(home, /data-print-page/);
	assert.equal([...home.matchAll(/class="section-number"/g)].length, 6);
});

test("selected and full bibliographies use the same reference numbers and real detail routes", async () => {
	const full = entries(archive), selected = entries(home);
	assert.equal(full.size, data.length);
	assert.equal(new Set(full.values()).size, data.length);
	assert.equal(selected.size, data.filter((p) => p.selected).length);
	for (const p of data) {
		assert.equal(selected.has(p.id), Boolean(p.selected));
		if (p.selected) assert.equal(selected.get(p.id), full.get(p.id));
		assert.ok(archive.includes(`href="/paper/publications/${p.id}/"`));
		const record = await read(`paper/publications/${p.id}/`);
		assert.ok(record.includes(`href="/paper/publications/#ref-${p.id}"`));
		assert.ok(record.includes(`href="/kinetic/publications/${p.id}/"`));
		assert.ok(record.includes(`href="/publications/${p.id}/"`));
		assert.match(record, /<details class="citation">/);
		assert.ok(record.includes(`year = {${p.year}}`));
		if (p.lineage) {
			assert.ok(full.has(p.lineage.sourceId));
			assert.ok(archive.includes(`href="#ref-${p.lineage.sourceId}" class="cross-ref"`));
			assert.ok(record.includes(`href="/paper/publications/${p.lineage.sourceId}/"`));
		}
	}
});

test("citations distinguish submissions and preprints and never emit false PDF links", () => {
	const bib = [...archive.matchAll(/<pre>@(\w+)\{([^,]+),([\s\S]*?)<\/pre>/g)];
	assert.equal(bib.length, data.length);
	assert.equal(new Set(bib.map((entry) => entry[2])).size, data.length);
	for(const [, type, , fields] of bib){
		assert.doesNotMatch(fields, /author = \{[^}]*\*/);
		if (/eprint = |note = \{(?:In Submission|Submitted to)/.test(fields)) assert.equal(type,"misc");
	}
	const preprints = data.filter(p => p.link?.startsWith("https://arxiv.org/abs/"));
	assert.equal((archive.match(/href="https:\/\/arxiv.org\/pdf\//g)??[]).length,preprints.length);
	for(const p of preprints)assert.ok(archive.includes(p.link.replace("/abs/","/pdf/")));
	assert.match(home, /ADS Track/);
	assert.match(home, /Oral/);
});

test("every Paper project retains a full manual and a real screenshot", async () => {
	const projects = [...home.matchAll(/href="\/paper\/projects\/([^/]+)\/"/g)];
	assert.ok(projects.length>=2);
	for(const [,id] of projects){
		const page=await read(`paper/projects/${id}/`);
		assert.match(page, /<figure>[\s\S]*<img [^>]*alt="/);
		assert.ok(page.includes(`href="/projects/${id}/"`));
		assert.ok(page.includes(`href="/paper/#project-${id}"`));
	}
});
