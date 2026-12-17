import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { fieldGrowth, horizonMap, surveyHeight } from "../src/components/atlas/uplift.ts";
import { attentionDelay, greeting, startle } from "../src/components/kinetic/robin-motion.ts";
import { shanghaiTime } from "../src/components/kinetic/shanghai.ts";
import { escapeWheel } from "../src/components/kinetic/escapement.ts";
import { connections } from "../src/components/kinetic/lineage.ts";

const tau = Math.PI * 2;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + " != " + b);
const difference = (a,b) => Math.atan2(Math.sin(a-b),Math.cos(a-b));

test("Shanghai tick, escapement and date wrap share a wall clock", () => {
	const midnight = Date.UTC(2026, 11, 16, 16, 0, 0);
	const previous = shanghaiTime(midnight - 1);
	const next = shanghaiTime(midnight + 110);
	assert.deepEqual([previous.hour,previous.minute,previous.second],[23,59,59]);
	assert.deepEqual([next.hour,next.minute,next.second],[0,0,0]);
	near(next.daylight,0);
	near(shanghaiTime(midnight + 12*3600000).daylight,1);
	near(difference(next.hand, previous.hand), -tau/60);
	near(difference(next.wheel, previous.wheel), tau/20);
	near(next.fork, -previous.fork);
	for(let s=0;s<60;s++){
		const t = midnight + 1000*s;
		const a = shanghaiTime(t-1), b = shanghaiTime(t);
		near(difference(a.hand,b.hand),0);
		near(difference(a.wheel,b.wheel),0);
		near(a.fork,b.fork);
		near(shanghaiTime(t+500).hand, -s*tau/60);
	}
});

test("cut wheel has five open spokes and valid front, rear and bevel faces", () => {
	const wheel = escapeWheel();
	const p = wheel.getAttribute("position");
	assert.ok(p.array.every(Number.isFinite));
	assert.ok(wheel.getAttribute("normal").array.every(Number.isFinite));
	wheel.computeBoundingBox();
	assert.ok(wheel.boundingBox.max.z - wheel.boundingBox.min.z > .012);
	assert.ok(wheel.boundingBox.max.x < .17);
	assert.equal(wheel.parameters.shapes.holes.length,5);
	const sectors = new Set();
	for (let i=0; i<p.count; i++){
		if(Math.hypot(p.getX(i),p.getY(i)) < .04){
			const angle = (Math.atan2(p.getY(i),p.getX(i)) + tau) % tau;
			sectors.add(Math.floor(5*angle/tau));
		}
	}
	assert.equal(sectors.size,5);
	wheel.dispose();
});

test("only authored relationships resolve, regardless of paper order or missing sources", () => {
	const start = {id:"source",year:"2022"};
	const end = {id:"end",year:"2025",source:"source"};
	const extra = {id:"missing",year:"2024",source:"nothing"};
	assert.deepEqual(connections([[start],[extra],[end]]),[{
		id:"end",first:"2022",year:"2025",
		start:{ring:0,jewel:0},end:{ring:2,jewel:0},
	}]);
	assert.deepEqual(connections([[end],[extra],[{...end,source:"end"}]]),[]);
	assert.equal(connections([[end],[extra,start]])[0].start.jewel,1);
});

test("year selection changes a field continuously without modifying its final elevation", () => {
	const years = [2022,2023,2024,2025,2025];
	let previous = 0;
	for (let t=2021;t<2027;t++) {
		const {count,lift}=fieldGrowth(years,t);
		assert.equal(count,years.filter(y=>y<=t).length);
		assert.ok(lift>0 && lift<=1 && lift>=previous);
		previous = lift;
		for(let i=0;i<=40;i++){
			const mode = i/40;
			near(surveyHeight(.32,.32,lift,mode),.32);
			near(surveyHeight(2,.32,lift,mode),surveyHeight(2,.32,lift,1-mode));
		}
	}
	near(previous,1);
	near(fieldGrowth([],2024).lift,1);
	for(let h=.32;h<=6;h+=.07) {
		near(surveyHeight(h,.32,1,0),h);
		near(surveyHeight(h,.32,1,1),h);
	}
});

test("the shadow atlas retains height precision and the field weights", () => {
	const h = new Float32Array([0,.32,1.41,5.91]);
	const w = new Float32Array([1,0,0, 0,1,0, 0,0,1, .32,.44,.24]);
	const atlas = horizonMap(h,w);
	for (let i=0;i<h.length;i++) {
		assert.ok(Math.abs((atlas[4*i]*256+atlas[4*i+1])/8192 - h[i])<1/8192);
		for(let k=0;k<2;k++)assert.ok(Math.abs(atlas[4*i+2+k]/255-w[i*3+k])<=1/255);
	}
});

test("Robin looks first, tracks after 120ms and immediately follows direct drag", () => {
	const look = attentionDelay();
	look(0,0,0,true);
	look(.04,1,.6,false);
	assert.equal(look(.14,1,.6,false).x,0);
	assert.equal(look(.17,1,.6,false).x,1);
	assert.equal(look(.18,-1,0,true).x,-1);
	assert.equal(greeting(.32).wink,1);
	assert.ok(startle(.1) > .95);
	assert.equal(startle(.55),0);
	for(const age of [-1,1.1,2]) {
		for(const value of Object.values(greeting(age))) near(value,0);
	}
});

test("edition homepages expose the portrait target and the authored idea trace", async () => {
	for(const edition of ["atlas","kinetic"]){
		const html = await readFile(new URL(`../dist/${edition}/index.html`,import.meta.url),"utf8");
		assert.equal((html.match(/<button[^>]*data-robin-star/g)??[]).length,1);
		if (edition === "kinetic"){
			assert.match(html, /data-watch/);
			assert.match(html,/data-source-id="online-convex-optimization-hard-constraints"/);
			assert.match(html,/data-trace-paper="enhancing-safety-rlhf-rectified-policy-optimization"/);
		}
	}
});
