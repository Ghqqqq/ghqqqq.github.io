import { Grid, Snake, type Vector2D } from "snake-game-engine";

export const directions = {
	up: { x: 0, y: -1 },
	right: { x: 1, y: 0 },
	down: { x: 0, y: 1 },
	left: { x: -1, y: 0 },
} as const;
export type Direction = keyof typeof directions;
export type Cell = Vector2D;
export type Pace = "chill" | "classic" | "rush";
export type Phase = "ready" | "running" | "paused" | "over" | "won";
export const sizes = {
	landscape: { width: 24, height: 12 },
	portrait: { width: 16, height: 18 },
};
const paces = { chill: 232, classic: 166, rush: 122 };
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;

// Equal-area boards keep the number of available cells constant on phones.
function opening(w: number, h: number) {
	const x = Math.floor(w * 0.57),
		y = Math.floor(h * 0.36);
	const reach = Math.floor(w * 0.23),
		drop = Math.ceil(h * 0.23);
	const body: Cell[] = [];
	for (let i = 0; i <= reach; i++) body.push({ x: x - i, y });
	for (let i = 1; i <= drop; i++) body.push({ x: x - reach, y: y + i });
	for (let i = 1; i <= reach; i++) body.push({ x: x - reach - i, y: y + drop });
	return { body, fruit: { x: x + Math.round(w * 0.19), y } };
}

// Use the engine's direction queue, collision, grid and scoring, driven by
// one external animation clock so rendering can interpolate between cells.
export class Game extends Snake<boolean> {
	phase: Phase = "ready";
	pace: Pace;
	demo = false;
	eaten = 0;
	previous: Cell[] = [];
	readonly width: number;
	readonly height: number;

	constructor(portrait: boolean, pace: Pace = "classic") {
		const size = portrait ? sizes.portrait : sizes.landscape;
		super(
			{
				...size,
				continuousSpace: false,
				tickRate: 6,
				scoreConfig: {
					foodMultiplier: 1,
					movementMultiplier: 0,
					useSnakeLength: false,
				},
			},
			{
				cellSize: 1,
				snakeRenderer: () => true,
				foodRenderer: () => true,
				clearRenderer: () => {},
			},
			() => {},
		);
		this.width = size.width;
		this.height = size.height;
		this.pace = pace;
		this.onGameOver = () => {
			this.phase = "over";
		};
		this.reset();
	}

	get points() {
		return this.score;
	}
	get body(): readonly Cell[] {
		return this.snake;
	}
	get fruit(): Cell | null {
		return this.phase === "won" ? null : this.food;
	}
	get heading(): Cell {
		return this.direction;
	}
	get bonus() {
		return (this.eaten + 1) % 5 === 0;
	}
	get period() {
		return (
			paces[this.pace] * Math.max(0.57, 1 - 0.034 * Math.floor(this.eaten / 3))
		);
	}
	get finished() {
		return this.phase === "won" || this.phase === "over";
	}

	reset() {
		const { body, fruit } = opening(this.width, this.height);
		this.grid = new Grid(this.width, this.height);
		this.snake = body;
		for (const point of body) this.grid.set(point, true);
		this.food = fruit;
		this.direction = directions.right;
		this.directionQueue = [];
		this.previous = body.slice();
		this.phase = "ready";
		this.demo = false;
		this.score = 0;
		this.eaten = 0;
		this.letSnakeGrow = false;
	}

	play() {
		if (this.finished) this.reset();
		this.phase = "running";
	}

	pause() {
		if (this.phase === "running") this.phase = "paused";
	}

	autoplay() {
		this.reset();
		this.demo = true;
		this.play();
	}

	steer(key: Direction) {
		if (this.finished) return;
		const next = directions[key];
		if (this.lastDirection.x === -next.x && this.lastDirection.y === -next.y)
			return;
		if (this.demo) {
			this.demo = false;
			this.score = 0;
		}
		if (this.phase !== "running") this.play();
		if (this.directionQueue.length < 2 && !same(next, this.lastDirection))
			this.setDirection(next);
	}

	step() {
		if (this.phase !== "running") return;
		if (this.demo) this.setDirection(this.route());
		this.previous = this.snake.slice();
		const dir = this.directionQueue[0] ?? this.direction;
		const eating =
			this.food.x === this.head.x + dir.x &&
			this.food.y === this.head.y + dir.y;
		// Grow on this step. On ordinary moves the engine vacates the tail
		// before testing the head, including a legal turn into that cell.
		this.letSnakeGrow = eating;
		this.config.scoreConfig.foodMultiplier = this.bonus ? 3 : 1;
		super.update();
		if (this.finished && !eating) this.snake = this.previous.slice();
		if (eating) this.eaten++;
	}

	protected override spawnFood() {
		if (this.grid.positionsEmpty.length === 0) {
			this.phase = "won";
			return true;
		}
		return super.spawnFood();
	}

	// Demo: shortest safe route to the fruit, preferring a long open exit
	// when the food is enclosed. No input or scoring is borrowed from a player.
	private route(): Cell {
		const seen = new Uint8Array(this.width * this.height);
		for (const p of this.snake.slice(0, -1)) seen[p.y * this.width + p.x] = 1;
		const queue = [{ cell: this.head, via: this.direction }];
		const turns = Object.values(directions);
		for (let i = 0; i < queue.length; i++) {
			const { cell, via } = queue[i];
			if (same(cell, this.food)) return via;
			for (const dir of turns) {
				const next = { x: cell.x + dir.x, y: cell.y + dir.y };
				const k = next.y * this.width + next.x;
				if (!this.grid.isInBounds(next) || seen[k]) continue;
				seen[k] = 1;
				queue.push({ cell: next, via: i === 0 ? dir : via });
			}
		}
		return queue[queue.length - 1].via;
	}
}
