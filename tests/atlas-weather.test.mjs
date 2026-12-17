import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
	resolveWeather,
	skies,
	weatherPeriod,
	weatherSystem,
} from "../src/components/atlas/weather.ts";

test("manual weather is bounded and stays selected across a complete cycle", () => {
	for (const value of [null, "", "unknown", "constructor", "auto"]) {
		assert.equal(resolveWeather(value), "auto");
	}
	for (const sky of skies) {
		assert.equal(resolveWeather(sky), sky);
		const weather = weatherSystem(sky);
		const start = weather.weights.slice();
		assert.ok(start.every((value) => value >= 0 && value <= 1));
		assert.deepEqual(weather.update(sky, weatherPeriod + 23), start);
		assert.equal(weather.sky, sky);
	}
});

test("automatic weather closes the loop with smooth changes in all four channels", () => {
	const weather = weatherSystem("auto");
	const visited = new Set();
	const first = weather.weights.slice();
	let previous = first;
	for (let tick = 0; tick < weatherPeriod * 32; tick++) {
		visited.add(weather.sky);
		const next = weather.update("auto", 1 / 32);
		next.forEach((value, i) => {
			assert.ok(value >= 0 && value <= 1);
			assert.ok(Math.abs(value - previous[i]) < 0.011);
		});
		assert.equal(next[1] * next[2], 0);
		previous = next;
	}
	assert.deepEqual(visited, new Set(skies));
	assert.deepEqual(weather.weights, first);
});

test("interrupted transitions resume from the visible mix and paused picks apply instantly", () => {
	const weather = weatherSystem("clear");
	const wet = weather.update("rain", 0.625);
	assert.equal(wet[1], 0.5);
	assert.deepEqual(weather.update("rain", 0, true), wet);
	assert.deepEqual(weather.update("snow", 0), wet);
	const step = weather.update("snow", 0.1);
	assert.ok(step[1] < wet[1] && step[2] > 0);
	assert.deepEqual(weather.update("snow", 2), weatherSystem("snow").weights);
	assert.deepEqual(weather.update("rain", 0, true), weatherSystem("rain").weights);
	assert.deepEqual(weather.update("auto", 0, true), weatherSystem("auto").weights);
});

test("only the overview has a weather selector and it is disabled until the 3D surface loads", async () => {
	const html = await readFile(new URL("../dist/atlas/index.html", import.meta.url), "utf8");
	const selectors = [...html.matchAll(/<select[^>]*data-weather-select[^>]*>(.*?)<\/select>/gs)];
	assert.equal(selectors.length, 1);
	assert.ok(selectors[0][0].includes("disabled"));
	assert.match(selectors[0][0], /aria-label="Mountain weather"/);
	assert.ok(selectors[0].index < html.indexOf('id="research"'));
	assert.deepEqual([...selectors[0][1].matchAll(/value="([a-z]+)"/g)].map((m) => m[1]), ["auto", ...skies]);
	const kinetic = await readFile(new URL("../dist/kinetic/index.html", import.meta.url), "utf8");
	assert.ok(!kinetic.includes("data-weather-select"));
});
