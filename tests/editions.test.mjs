import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { editionPath, otherEdition } from "../src/components/editions.ts";
import { fields } from "../src/components/atlas/atlas-data.ts";
import {
	sectionFaces,
	coastline,
} from "../src/components/atlas/survey-base.ts";
import { terrainElevation } from "../src/components/atlas/terrain.ts";

const built = (path = "") =>
	readFile(new URL(`../dist/${path}index.html`, import.meta.url), "utf8");

test("only the neutral homepage uses the saved edition and legacy bookmarks", async () => {
	const home = await built();
	const scripts = Array.from(
		home.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g),
		(m) => m[1],
	);
	const preference = scripts.find(
		(script) =>
			script.includes("homepage-edition") &&
			script.includes("location.replace"),
	);
	assert.ok(preference);
	assert.ok(home.indexOf(preference) < home.indexOf("<body"));
	for (const path of ["kinetic/", "atlas/","paper/"])
		assert.ok(!(await built(path)).includes(preference));
	for (const [choice, hash, search, expected] of [
		[null, "", "", null],
		["paper", "", "", null],
		["paper", "#experience", "?ref=cv", null],
		["unknown", "", "?ref=cv", null],
		[null, "#publications", "", null],
		[null, "#field-agents", "", null],
		["paper", "#field-agents", "", null],
		["atlas", "#ref-example", "", null],
		["kinetic", "#projects", "", null],
		["paper", "", "?view=assembly", "/kinetic/?view=assembly"],
		["paper", "#paper-ideatrail", "", "/atlas/#paper-ideatrail"],
		["kinetic", "", "", "/kinetic/"],
		["kinetic", "#research", "?ref=cv", "/kinetic/?ref=cv#research"],
		["kinetic", "#publications", "?from=lab", "/kinetic/?from=lab#research"],
		["atlas", "#awards", "?ref=cv", "/atlas/?ref=cv#awards"],
		["atlas", "", "", "/atlas/"],
		["atlas", "", "?view=assembly", "/kinetic/?view=assembly"],
		["atlas", "", "?view=robin", "/kinetic/?view=robin"],
		[null, "", "?view=snake", "/kinetic/?view=snake"],
		[null, "", "?view=clock", "/kinetic/?view=clock"],
		["paper", "", "?weather=snow&year=2024", "/atlas/?weather=snow&year=2024"],
		["denied", "", "?year=2022", "/atlas/?year=2022"],
		["kinetic", "", "?surface=contours", "/atlas/?surface=contours"],
		["kinetic", "#paper-ideatrail", "", "/atlas/#paper-ideatrail"],
		[
			"kinetic",
			"#publications-agent-llm-alignment",
			"",
			"/atlas/#publications-agent-llm-alignment",
		],
		["denied", "#index", "", "/atlas/#index"],
		["denied", "", "", null],
	]) {
		let route = null;
		runInNewContext(preference, {
			URLSearchParams,
			location: {
				hash,
				search,
				replace: (target) => {
					route = target;
				},
			},
			localStorage: {
				getItem: () => {
					if (choice === "denied") throw new Error("Storage disabled");
					return choice;
				},
			},
		});
		assert.equal(route, expected);
	}
});

test("all editions offer the other two without JavaScript and preserve catalogue context",async()=>{
	for(const [edition, path] of [["kinetic","kinetic/"],["atlas","atlas/"],["paper","paper/"]]){
		const html=await built(path);
		assert.ok(html.includes(`data-edition-menu="${edition}"`));
		for(const to of ["kinetic","atlas","paper"]){
			if(to===edition)continue;
			assert.ok(html.includes(`href="/${to}/" data-switch-edition="${to}"`));
		}
	}
	for (const [path, hash, paper] of [
		["/kinetic/","#experience","/paper/#experience"],
		["/atlas/","#practice","/paper/#experience"],
		["/atlas/","#profile","/paper/#about"],
		["/atlas/","#paper-example","/paper/publications/example/"],
		["/atlas/","#index","/paper/publications/"],
		["/projects/","","/paper/#projects"],
		["/kinetic/projects/block/","#overview","/paper/projects/block/"],
		["/publications/","#publications-2025","/paper/publications/#year-2025"],
		["/kinetic/publications/","#year-2025","/paper/publications/#year-2025"],
		["/publications/example/","","/paper/publications/example/"],
		["/kinetic/publications/example/","","/paper/publications/example/"],
	])assert.equal(editionPath("paper",path,hash),paper);
	assert.equal(editionPath("atlas","/paper/","#experience"),"/atlas/#practice");
	assert.equal(editionPath("kinetic","/paper/","#projects"),"/kinetic/projects/");
	assert.equal(editionPath("atlas","/paper/publications/","#ref-example"),"/publications/example/");
	const paper=await built("paper/");
	for (const {id} of fields)assert.ok(paper.includes(`id="field-${id}"`));
});

test("switches preserve research directions, notebooks, year indices and article identifiers", async () => {
	const home = await built("kinetic/"),
		atlas = await built("atlas/");
	for (const [kinetic, map] of [
		["#about", "#profile"],
		["#experience", "#practice"],
		["#awards", "#awards"],
		["#service", "#service"],
		["#research", "#research"],
	]) {
		assert.ok(home.includes('id="' + kinetic.slice(1) + '"'));
		assert.ok(atlas.includes('id="' + map.slice(1) + '"'));
		assert.equal(otherEdition("kinetic", "/", kinetic), "/atlas/" + map);
		assert.equal(otherEdition("atlas", "/atlas/", map), "/kinetic/" + kinetic);
	}
	for (const { id } of fields) {
		const anchor = "#field-" + id;
		assert.ok(home.includes('data-direction="' + id + '"'));
		assert.equal(
			otherEdition("atlas", "/atlas/", anchor),
			"/kinetic/" + anchor,
		);
		assert.equal(
			otherEdition("kinetic", "/kinetic", anchor),
			"/atlas/" + anchor,
		);
	}
	assert.equal(
		otherEdition("atlas", "/atlas", "#paper-paper-1"),
		"/kinetic/publications/paper-1/",
	);
	assert.equal(
		otherEdition("atlas", "/atlas", "#index"),
		"/kinetic/publications/",
	);
	assert.equal(
		otherEdition("atlas", "/publications", "#publications-2026"),
		"/kinetic/publications/#year-2026",
	);
	assert.equal(
		otherEdition("kinetic", "/kinetic/publications/", "#year-2026"),
		"/publications/#publications-2026",
	);
	assert.equal(
		otherEdition(
			"kinetic",
			"/kinetic/projects/codex-overleaf-link/",
			"#plates",
		),
		"/projects/codex-overleaf-link/#plates",
	);
});

test("the cutaway meets the triangular height field and closes on desktop and mobile", () => {
	for (const columns of [207, 345]) {
		const rows = Math.round(((columns - 1) * 28) / 34) + 1;
		const heights = Float32Array.from({ length: columns * rows }, (_, i) =>
			terrainElevation(
				((i % columns) * 34) / (columns - 1) - 17,
				(Math.floor(i / columns) * 28) / (rows - 1) - 14,
				fields,
			),
		);
		const mesh = sectionFaces(heights, columns, rows);
		assert.ok(mesh.length > 18 * 200);
		assert.equal(mesh.length % 18, 0);
		const ends = new Map();
		for (let i = 0; i < mesh.length; i += 18) {
			for (const j of [i, i + 3]) {
				assert.equal(mesh[j + 1], Math.fround(coastline));
				assert.ok(Number.isFinite(mesh[j]) && Number.isFinite(mesh[j + 2]));
				const point = mesh[j].toFixed(5) + ":" + mesh[j + 2].toFixed(5);
				ends.set(point, (ends.get(point) ?? 0) + 1);
			}
			assert.ok(mesh[i + 7] < 0);
		}
		assert.deepEqual(
			[...ends].filter(([, degree]) => degree % 2 !== 0),
			[],
		);
	}
	assert.equal(sectionFaces(new Float32Array([0, 0, 0, 0]), 2, 2).length, 0);
	assert.equal(sectionFaces(new Float32Array([1, 0, 0, 0]), 2, 2).length, 18);
});

test("every year stop is drawn from selected papers and maps to a visible control", async () => {
	const atlas = await built("atlas/");
	const data = JSON.parse(
		atlas.match(
			/<script[^>]*id="atlas-paper-data"[^>]*>([\s\S]*?)<\/script>/,
		)[1],
	);
	const years = [
		...new Set(data.filter((p) => p.selected).map((p) => p.year)),
	].sort();
	assert.deepEqual(
		Array.from(atlas.matchAll(/data-trail-year="(\d+)"/g), (m) => Number(m[1])),
		years,
	);
	assert.ok(
		atlas.includes(
			`max="${years.length - 1}" step="1" value="${years.length - 1}"`,
		),
	);
	assert.match(
		atlas,
		/<input id="trail-through" aria-label="[^"]+" type="range"/,
	);
});
