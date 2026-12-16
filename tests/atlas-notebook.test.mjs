import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { fields, fieldForPaper, isCobaltPhase } from "../src/components/atlas/atlas-data.ts";
import { sortFieldLog } from "../src/components/atlas/field-log.ts";
import { orderTrailStops, routeTrailStops, trailSegmentsCross } from "../src/components/atlas/research-trail-path.ts";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("the trail visits every selected paper oldest first, continuing its field before minimizing travel", async () => {
	const html = await read("dist/atlas/index.html");
	const papers = JSON.parse(html.match(/id="atlas-paper-data"[^>]*>([\s\S]*?)<\/script>/)[1]);
	const stops = fields.flatMap(field => papers.filter(p => p.selected && fieldForPaper(p) === field.id).map((paper, index) => ({
		id: paper.id, year: paper.year, field: field.id, order: papers.indexOf(paper),
		x: field.x + Math.cos(0.5 + index * 1.65) * (1.5 + index % 2 * 0.8),
		z: field.z + Math.sin(0.5 + index * 1.65) * (1.5 + index % 2 * 0.8),
	})));
	const original = structuredClone(stops);
	const ordered = orderTrailStops(stops);
	assert.deepEqual(stops, original, "ordering must not mutate the marker records");
	assert.equal(ordered.length, papers.filter(p => p.selected).length);
	assert.deepEqual(ordered.map(p => [p.year, p.field]), [
		[2022, "foundations"], [2023, "foundations"], [2024, "foundations"],
		[2025, "foundations"], [2025, "foundations"], [2025, "agents"],
		[2026, "agents"], [2026, "agents"],
		[2026, "applications"], [2026, "applications"], [2026, "applications"],
	]);
	for (let i = 1; i < ordered.length; i++) {
		const previous = ordered[i - 1], next = ordered[i];
		const remaining = ordered.slice(i).filter(p => p.year === next.year);
		const sameField = remaining.filter(p => p.field === previous.field);
		const candidates = sameField.length ? sameField : remaining;
		assert.ok(candidates.includes(next));
		const distances = candidates.map(p => Math.hypot(p.x - previous.x, p.z - previous.z));
		assert.equal(Math.hypot(next.x - previous.x, next.z - previous.z), Math.min(...distances));
	}
	const path = routeTrailStops(ordered);
	let last = -1;
	for (const stop of ordered) {
		const index = path.indexOf(stop);
		assert.ok(index > last, "routing must preserve every stop in order");
		last = index;
	}
	for (let i = 1; i < path.length; i++)
		for (let j = i + 2; j < path.length; j++)
			assert.equal(trailSegmentsCross(path[i - 1], path[i], path[j - 1], path[j]), false);
	assert.deepEqual(orderTrailStops([]), []);
	assert.deepEqual(routeTrailStops([]), []);
});

test("field log sorts precise dates before year-only records and preserves ties without mutation", () => {
	const entries = [
		{ id: "year", date: "2026" }, { id: "old", date: "2025.12" },
		{ id: "month", date: "2026.01" }, { id: "tie", date: "2026" },
		{ id: "latest", date: "2026.08" },
	];
	const original = structuredClone(entries);
	assert.deepEqual(sortFieldLog(entries).map(e => e.id), ["latest", "month", "year", "tie", "old"]);
	assert.deepEqual(entries, original);
});

test("the editable collection renders its latest six before the biography and experience", async () => {
	const entries = JSON.parse(await read("src/content/field-log.json"));
	const config = await read("src/content.config.ts");
	assert.match(config, /loader: file\("src\/content\/field-log.json"\)/);
	assert.match(config, /kind: z.enum\(\["position", "paper", "award", "talk", "news"\]\)/);
	assert.equal(entries.length, 8);
	assert.equal(new Set(entries.map(e => e.id)).size, entries.length);
	const html = await read("dist/atlas/index.html");
	const journey = html.match(/<section[^>]*id="journey"[^>]*>([\s\S]*?)<\/section>/)[1];
	const rendered = [...journey.matchAll(/<li data-field-log-entry="([^"]+)">([\s\S]*?)<\/li>/g)];
	assert.deepEqual(rendered.map(e => e[1]), sortFieldLog(entries).slice(0, 6).map(e => e.id));
	assert.ok(journey.indexOf("field-log-title") < journey.indexOf("Ideas into"));
	for (const [, id, row] of rendered) {
		const entry = entries.find(e => e.id === id);
		assert.ok(row.includes(`>${entry.date}</time>`));
		assert.ok(row.includes(`>${entry.kind}</span>`));
		if (entry.href) assert.ok(row.includes(`href="${entry.href}"`));
	}
	const experience = JSON.parse(await read("src/content/experience.json"));
	const awards = JSON.parse(await read("src/content/awards.json"));
	for (const entry of entries) {
		if (entry.kind === "position") {
			const item = experience.find(e => entry.text === `Joined ${e.organization} as ${e.title}`);
			assert.equal(entry.date, item?.period.slice(0, 7));
		} else if (entry.kind === "award") {
			const item = awards.find(a => entry.text.startsWith(a.title));
			assert.equal(entry.date, String(item?.year));
		} else {
			const source = await read(`src/content${entry.href}.mdx`);
			assert.match(source, /status: "(conference|journal|preprint)"/);
			assert.ok(source.includes(`year: ${entry.date}`));
			assert.match(entry.date, /^\d{4}$/);
		}
	}
});

test("all notebook chapters use the reading surface and retain manuscript depth and controls", async () => {
	assert.equal(isCobaltPhase("awards"), false);
	const html = await read("dist/atlas/index.html");
	for (const id of ["journey", "awards", "service"])
		assert.match(html, new RegExp(`<section id="${id}" class="[^"]*reading-chapter"`));
	assert.equal((html.match(/data-ms-depth=/g) ?? []).length, 132);
	assert.match(html, /data-toggle-motion/);
	assert.match(html, /Plate II — Field survey \/ Plan view/);
	const pins = [...html.matchAll(/<button[^>]*data-paper-pin=[^>]*>/g)];
	assert.ok(pins.every(([tag]) => /data-survey-year="\d{4}"/.test(tag)));
	const controller = await read("src/components/atlas/controller.ts");
	assert.match(controller, /dataset.homeHero = isCobaltPhase\(phase\)/);
	assert.match(controller, /meta\[name="theme-color"\]/);
	const css = await read("src/components/atlas/atlas-survey.css");
	assert.match(css, /\[data-scene-visible="false"\] .atlas-world/);
});

test("the shipped homepage assets contain no refresh comparison scaffold", async () => {
	const html = await read("dist/atlas/index.html");
	const assets = await readdir(new URL("../dist/_astro/", import.meta.url));
	const texts = await Promise.all(assets.filter(f => /\.(js|css)$/.test(f)).map(f => read(`dist/_astro/${f}`)));
	// JavaScript libraries legitimately use Object.prototype; reject scaffold identifiers.
	for (const text of [html, ...texts])
		assert.doesNotMatch(text, /data-variant|prototype-(?:trail|scene|variant)|PrototypeVariant|PROTOTYPE_VARIANTS|\?variant=/);
});
