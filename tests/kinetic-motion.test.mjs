import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
	blink,
	facing,
	headTilt,
	repose,
} from "../src/components/kinetic/robin-motion.ts";
import {
	advance,
	assembly,
	assemblyDuration,
	insertion,
	ramp,
	ringPose,
} from "../src/components/kinetic/staging.ts";

test("assembly starts as a drawing, seats the rings in order and clears the highlight", () => {
	assert.deepEqual(assembly(0), { draft: 1, weave: 0, sweep: 5.1, turn: 1 });
	for (const t of [assemblyDuration, assemblyDuration + 1, 80]) {
		assert.deepEqual(assembly(t), { draft: 0, weave: 1, sweep: -5.1, turn: 0 });
	}
	for (let i = 0; i < 3; ++i) {
		assert.equal(insertion(i, 0), 1);
		assert.equal(insertion(i, assemblyDuration), 0);
	}
	let last = assembly(0);
	for (let tick = 0; tick < 240; tick++) {
		const t = tick / 100;
		const state = assembly(t);
		assert.ok(state.draft <= last.draft && state.weave >= last.weave);
		assert.ok(state.sweep <= last.sweep && state.turn <= last.turn);
		assert.ok(
			insertion(2, t) <= insertion(1, t) && insertion(1, t) <= insertion(0, t),
		);
		last = state;
	}
});

test("the portrait only rests after inactivity and wakes on input", () => {
	for (const idle of [0, 3, 12, 21.9, 25, 33]) assert.equal(repose(idle), 0);
	assert.equal(repose(23), 1);
	assert.equal(repose(55), 1);
});

test("Robin stays near the painted front even under extreme input", () => {
	assert.deepEqual(facing(0, 0, 0), { yaw: 0, pitch: 0, roll: 0 });
	for (const sign of [-1, 1]) {
		const angle = facing(500 * sign, 800 * sign, 200 * sign);
		const degrees = (radians) => (radians * 180) / Math.PI;
		assert.ok(Math.abs(degrees(angle.yaw) - 17 * sign) < 1e-6);
		assert.ok(Math.abs(degrees(angle.pitch) - 8 * sign) < 1e-6);
		assert.ok(Math.abs(degrees(angle.roll) - 8 * sign) < 1e-6);
	}
});

test("rings align concentrically before sliding apart, in either direction", () => {
	for (const time of [0, 5, 15, 100]) {
		let previous = 0;
		for (let frame = 0; frame <= 200; frame++) {
			const progress = frame / 200;
			const [a, b, c] = [0, 1, 2].map((i) => ringPose(i, time, progress, 0));
			assert.ok(a.height >= previous);
			assert.ok(Math.abs(c.height + a.height) < 1e-9);
			assert.equal(b.height, 0);
			assert.equal(Math.abs(b.depth), 0);
			if (a.height > 0) {
				for (const ring of [a, b, c]) {
					assert.equal(Math.abs(ring.yaw), 0);
					assert.equal(Math.abs(ring.roll), 0);
					assert.ok(Math.abs(ring.pitch + 1.315) <= 0.12);
				}
			}
			previous = a.height;
		}
		assert.equal(previous, 2.47);
	}
});

test("manual disassembly reverses in place and stops at the requested endpoint", () => {
	for (const rate of [24, 30, 60, 120]) {
		let progress = 0;
		for (let i = 0; i < rate / 2; i++)
			progress = advance(progress, 1, 1 / (1.06 * rate));
		assert.ok(progress > 0.45 && progress < 0.49);
		const reversed = advance(progress, 0, 1 / (1.06 * rate));
		assert.ok(reversed < progress && reversed > 0.4);
		assert.equal(advance(reversed, 0, 1), 0);
		assert.equal(advance(reversed, 1, 1), 1);
	}
});

test("scrubbed transitions clamp to a completely hidden or revealed state", () => {
	assert.equal(ramp(-0.5, 0.2, 0.8), 0);
	assert.equal(ramp(1.2, 0.2, 0.8), 1);
	for (let i = 0; i <= 100; i++) {
		const forward = ramp(i / 100, 0.2, 0.8);
		const reverse = ramp(1 - i / 100, 0.2, 0.8);
		assert.ok(Math.abs(forward + reverse - 1) < 1e-9);
	}
});

test("the instrument stays within the intro and research grid, above the notebook", async () => {
	const css = await readFile(
		new URL("../src/components/kinetic/kinetic.css", import.meta.url),
		"utf8",
	);
	const stage = css.match(/(?:^|\})\s*\.stage\s*\{([^}]+)\}/)?.[1];
	assert.match(stage, /grid-area:\s*1\s*\/\s*1\s*\/\s*3/);
	assert.match(stage, /position:\s*sticky/);
	assert.doesNotMatch(stage, /margin(?:-bottom)?:/);
	assert.match(css, /\.lab\s*\{[^}]*overflow:\s*clip/);
	assert.match(css, /\.stage\s*\{[^}]*align-self:\s*stretch/);
	const preview = await readFile(
		new URL("../dist/kinetic/index.html", import.meta.url),
		"utf8",
	);
	assert.ok(
		preview.includes('class="notebook"') &&
			preview.includes('class="fallback"'),
	);
	assert.match(preview, /<img class="fallback" [^>]*\.webp/);
	assert.equal((preview.match(/data-callout="/g) ?? []).length, 3);
	assert.equal((preview.match(/data-field="/g) ?? []).length, 3);
	assert.ok(preview.includes("IdeaTrail") && preview.includes("Analemma"));
});

test("Robin blinks briefly, opens between paired blinks and tilts both ways", () => {
	assert.equal(blink(0), 0);
	assert.equal(blink(2.2), 1);
	assert.equal(blink(2.4), 0);
	assert.equal(blink(7), 1);
	assert.equal(blink(7.2), 0);
	assert.ok(blink(7.39) > 0 && blink(7.39) < 1);
	assert.ok(headTilt(1.35) > 0 && headTilt(6.15) < 0);
	for (let frame = 0; frame < 60 * 36; frame++) {
		const t = frame / 60;
		assert.ok(blink(t) >= 0 && blink(t) <= 1);
		assert.ok(Math.abs(headTilt(t)) <= 1);
	}
});
