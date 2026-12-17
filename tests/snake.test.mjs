import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Grid } from "snake-game-engine";
import { Game, directions, sizes } from "../src/components/snake/game.ts";
import { pose } from "../src/components/snake/board.ts";
import { segments } from "../src/components/snake/segments.ts";

// Start at a known point without relying on the engine's random food sequence.
class Fixture extends Game {
	arrange(body, fruit, heading = directions.right) {
		this.grid = new Grid(this.width, this.height);
		for (const cell of body) this.grid.set(cell, true);
		this.snake = body;
		this.previous = body.slice();
		this.food = fruit;
		this.direction = heading;
		this.play();
	}
	ahead() {
		this.food = { x: this.head.x + this.direction.x, y: this.head.y + this.direction.y };
	}
}

test("both boards fit 288 cells and the first apple is reachable from rest", () => {
	for (const portrait of [false, true]) {
		const game = new Game(portrait);
		const initial = game.body.slice();
		assert.equal(game.width * game.height, 288);
		assert.equal(game.width, portrait ? sizes.portrait.width : sizes.landscape.width);
		game.step();
		assert.deepEqual(game.body, initial);
		assert.equal(game.phase, "ready");
		game.play();
		const steps = game.fruit.x - game.head.x;
		for (let i = 0; i < steps; i++) game.step();
		assert.equal(game.points, 1);
		assert.equal(game.body.length, initial.length + 1);
		assert.ok(!game.body.some(p => p.x === game.fruit.x && p.y === game.fruit.y));
		game.reset();
		assert.equal(game.points, 0);
		assert.deepEqual(game.body, initial);
	}
});

test("two queued corners survive repeats, reversal attempts, and pause", () => {
	const game = new Game(false);
	const { x, y } = game.head;
	game.steer("left");
	assert.equal(game.phase, "ready");
	for (const key of ["up", "down", "up", "left", "down"]) game.steer(key);
	game.step();
	assert.deepEqual(game.head, { x, y: y - 1 });
	game.pause();
	game.step();
	assert.deepEqual(game.head, { x, y: y - 1 });
	game.play();
	game.step();
	assert.deepEqual(game.head, { x: x - 1, y: y - 1 });
	game.step();
	assert.deepEqual(game.head, { x: x - 2, y: y - 1 });
});

test("moving into the departing tail is legal, hitting a live segment is not", () => {
	const body = [{x:2,y:2},{x:2,y:3},{x:3,y:3},{x:3,y:2}];
	for (const crash of [false,true]) {
		const game = new Fixture(false);
		const run = crash ? [...body,{x:4,y:2}] : body.slice();
		game.arrange(run.slice(), {x:0,y:0});
		game.step();
		assert.equal(game.phase, crash ? "over" : "running");
		assert.equal(game.body.length, run.length);
		if (crash) assert.deepEqual(game.body, run);
		else assert.deepEqual(game.head, {x:3,y:2});
	}
});

test("the last free cell wins the game and a restart clears all state", () => {
	const game = new Fixture(false);
	const path = [];
	for (let y=0; y<game.height; y++) {
		for (let i=0; i<game.width; i++) {
			path.push({x:y%2 ? game.width-1-i : i,y});
		}
	}
	const last = path.shift();
	game.arrange(path,last,directions.left);
	game.step();
	assert.equal(game.phase,"won");
	assert.equal(game.fruit,null);
	assert.equal(game.points,1);
	assert.equal(game.body.length,game.width * game.height);
	game.play();
	assert.equal(game.phase,"running");
	assert.equal(game.points,0);
	assert.equal(game.eaten,0);
});

test("fifth pickup is a triple point star, pacing speeds up and remains bounded", () => {
	const game = new Fixture(false);
	const period = game.period;
	for(const speed of ["chill","classic","rush"]) {
		const active = new Fixture(false,speed);
		active.play();
		for(let i=0; i<5; i++) {
			assert.equal(active.bonus,i===4);
			active.ahead();
			active.step();
		}
		assert.equal(active.points,7);
		assert.equal(active.bonus,false);
		active.eaten=500;
		assert.ok(active.period > 65 && active.period < period);
	}
	assert.ok(new Game(false,"rush").period < period);
	assert.ok(new Game(false,"chill").period > period);
});

test("wall impacts freeze the final board until explicit replay", () => {
	const game = new Game(false);
	game.play();
	for (let i=0; i<game.width; i++) game.step();
	assert.equal(game.phase,"over");
	const last = game.body.slice();
	assert.equal(game.head.x,game.width-1);
	game.steer("up");
	game.step();
	assert.deepEqual(game.body,last);
	assert.equal(game.phase,"over");
});

test("demo steers to food; taking over clears its score", () => {
	const game = new Game(true);
	game.autoplay();
	for(let i=0;i<3;i++)game.step();
	assert.equal(game.points,1);
	game.steer("down");
	assert.equal(game.points,0);
	assert.equal(game.demo,false);
	game.step();
	assert.deepEqual(game.heading,directions.down);
});

test("sleeves stay finite during cornering and growth on a fixed-size draw buffer", () => {
	const game = new Fixture(false);
	const tube = segments(288,game.height,false);
	game.play();
	for (const key of ["right","up","left","left","up"]) {
		if (key==="right") game.ahead();
		game.steer(key);
		game.step();
		for(const fraction of [0,.25,.5,.75,1]){
			const drawing=pose(game,fraction,0,0);
			assert.equal(drawing.body.length,game.body.length);
			tube.update(drawing.body,0);
			const geometry=tube.mesh.geometry;
			assert.ok(geometry.drawRange.count > 0 && geometry.drawRange.count <= geometry.index.count);
			const positions=geometry.getAttribute("position");
			const count=positions.updateRanges[0].count;
			assert.ok(positions.array.subarray(0,count).every(Number.isFinite));
		}
	}
	tube.mesh.geometry.dispose();
	tube.mesh.material.dispose();
});

test("the footer game and its accessible controls ship once in each layout", async () => {
	for(const page of ["kinetic","atlas","kinetic/publications","projects"]){
		const html = await readFile(new URL(`../dist/${page}/index.html`,import.meta.url),"utf8");
		for(const key of ["snake-trigger","snake-board-wrap","snake-board"]){
			assert.equal(html.split('id="'+key+'"').length,2);
		}
		assert.match(html,/aria-controls="snake-board-wrap"/);
		assert.equal((html.match(/data-turn="/g)??[]).length,4);
	}
});
