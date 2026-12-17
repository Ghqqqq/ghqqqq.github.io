import assert from "node:assert/strict";
import test from "node:test";
import { nativeRatio, renderQuality } from "../src/components/render-quality.ts";
import { dialFace, screw } from "../src/components/kinetic/machining.ts";
import { carveChannels } from "../src/components/atlas/erosion.ts";
import { readRelief, surfaceHeight } from "../src/components/atlas/relief.ts";
import { bridgePose } from "../src/components/bridge-pose.ts";
import { readFile } from "node:fs/promises";

test("high DPI is available at rest; large canvas allocations are bounded", () => {
	for (const [w,h,dpr,expected] of [[390,844,3,3],[1440,900,2,2],[1280,780,1,1]]) {
		assert.equal(nativeRatio(w,h,dpr),expected);
	}
	const large = nativeRatio(5120,2880,2);
	assert.ok(5120*2880*large**2 <= 6_300_001);
});

test("water cuts a valley and drains downhill without moving the coastline", () => {
	const size = 31;
	const ridge = Float32Array.from({length:size*size},(_, i) =>
		Math.max(0,2 + .09*Math.abs(i%size-15) - .1*Math.floor(i/size)));
	const heights = ridge.slice();
	const drainage = carveChannels(heights,size,.09);
	assert.ok(drainage[15*size+15] > drainage[15*size+4]);
	assert.ok(heights.some((h,i) => h < ridge[i]));
	assert.ok(heights.every((h,i) => Number.isFinite(h) && (h>.32) === (ridge[i]>.32)));
	assert.deepEqual(drainage,carveChannels(ridge.slice(),size,.09));
});

test("the paper path rests on the same triangle diagonal as the relief", () => {
	const sample = surfaceHeight(new Float32Array([1,2,3,6]),2);
	assert.equal(sample(-17,-14),1);
	assert.equal(sample(17,14),6);
	assert.equal(sample(0,0),2.5);
	assert.equal(sample(-8.5,-7),1.75);
	assert.equal(sample(8.5,7),4.25);
	assert.throws(() => readRelief(new ArrayBuffer(40),430));
});

test("a single stall does not degrade quality, repeated stalls do; pause restores native", () => {
	const quality = renderQuality();
	quality.resize(390,844,3);
	assert.equal(quality.sample(1000,false,false),3);
	assert.equal(quality.sample(1190,false,false),3);
	let t = 1190, ratio = 3;
	for(let i=0; i<50; i++) ratio = quality.sample(t+=33,false,false);
	assert.equal(ratio,3);
	for(let i=0; i<12; i++) ratio = quality.sample(t+=40,true,false);
	assert.ok(ratio<3);
	assert.equal(quality.sample(t+=16,false,true),3);
	for(let i=0; i<170; i++) ratio = quality.sample(t+=33,false,false);
	assert.equal(ratio,3);
});

test("graduations have a recessed floor and a vertex normal for every corner", () => {
	const face = dialFace(3.09,false);
	const positions = face.getAttribute("position");
	assert.equal(positions.count, face.getAttribute("normal").count);
	assert.equal(positions.count, face.getAttribute("color").count);
	assert.ok(face.getAttribute("normal").array.every(Number.isFinite));
	face.computeBoundingBox();
	assert.ok(Math.abs(face.boundingBox.max.z - face.boundingBox.min.z - .016) < 1e-5);
	const cap = screw();
	cap.computeBoundingBox();
	assert.ok(cap.boundingBox.min.y > 0);
});

test("both halves of the edition change arrive at an identical plate", () => {
	assert.deepEqual(bridgePose(1,true),bridgePose(1,false));
	for (const kinetic of [true,false]) {
		const start=bridgePose(0,kinetic), end=bridgePose(1,kinetic);
		assert.equal(start.ink,0);
		assert.equal(start.mask,0);
		assert.equal(end.mask,1);
		assert.equal(end.ink,1);
		assert.equal(end.travel,1);
		let last = start;
		for(let i=1;i<=60;i++){
			const current=bridgePose(i/60,kinetic);
			assert.ok(current.pin>=last.pin && current.pivot>=last.pivot && current.lift<=last.lift);
			last=current;
		}
	}
});

test("the published homepages have matching survey profiles, a shared portrait and both terrain tiers", async () => {
	const files = await Promise.all(["kinetic", "atlas"].map(edition =>
		readFile(new URL(`../dist/${edition}/index.html`,import.meta.url),"utf8")));
	const drawings = files.map(html => Array.from(html.matchAll(/<polyline points="([^"]+)"/g), m=>m[1]));
	for (const html of files) {
		assert.equal((html.match(/id="robin-view"/g) ?? []).length,1);
		assert.ok(html.includes("data-robin-motion"));
	}
	assert.ok(drawings[0].length>=24);
	assert.deepEqual(drawings[0],drawings[1]);
	for(const segments of [430,670]){
		const file = await readFile(new URL(`../dist/relief/${segments}.bin`,import.meta.url));
		const {heights,lighting,drainage}=readRelief(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),segments);
		assert.ok(heights.some(h=>h>3));
		assert.ok(lighting.every(v=>v>=.39 && v<=1));
		assert.ok(drainage.some(v=>v>100));
	}
});
