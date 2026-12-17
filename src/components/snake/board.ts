import type { Game } from "./game";

export type Skin = "ink" | "paper" | "atlas";
export type Pose = { x: number; y: number; angle: number; scale: number };
export type Drawing = {
	body: Pose[];
	target: Pose | null;
	bonus: boolean;
	time: number;
	collected: number;
};
export type Renderer = {
	size: (width: number, height: number, ratio: number) => void;
	draw: (state: Drawing) => void;
	dispose: () => void;
};

export function pose(
	game: Game,
	fraction: number,
	time: number,
	collected: number,
): Drawing {
	const last = game.previous;
	const body = game.body.map((p, i) => {
		const start = last[Math.min(i, last.length - 1)];
		const x = start.x + (p.x - start.x) * fraction;
		const y = start.y + (p.y - start.y) * fraction;
		const taper = Math.max(0, i - game.body.length + 4);
		return {
			x: x + 0.5,
			y: y + 0.5,
			angle: 0,
			scale:
				(1 - 0.047 * taper * taper) * (i === 0 ? 1 + collected * 0.105 : 1),
		};
	});
	body.forEach((part, i) => {
		const before = body[Math.max(i - 1, 0)];
		const after = body[Math.min(i + 1, body.length - 1)];
		part.angle =
			i === 0
				? Math.atan2(game.heading.y, game.heading.x)
				: Math.atan2(before.y - after.y, before.x - after.x);
	});
	const target = game.fruit && {
		x: game.fruit.x + 0.5,
		y: game.fruit.y + 0.5,
		angle: 0,
		scale: (0.986 + 0.036 * Math.sin(time * 3.1)) * (1 - collected * 0.5),
	};
	return { body, target, time, bonus: game.bonus, collected };
}

const colors = {
	ink: {
		board: "#17191d",
		minor: "#ffffff0a",
		major: "#ffffff15",
		text: "#aab0b9",
		edge: "#a39e97",
		body: "#ff5925",
		accent: "#ffc372",
		inset: "#0c0e10",
	},
	paper: {
		board: "#ecece5",
		minor: "#252d330c",
		major: "#232f3b1c",
		text: "#4e5762",
		edge: "#525452",
		body: "#e83b15",
		accent: "#ffbe69",
		inset: "#f6f6f0",
	},
	atlas: {
		board: "#102bae",
		minor: "#aecaff18",
		major: "#c8dcff28",
		text: "#b8d9ff",
		edge: "#abcdff",
		body: "#edff61",
		accent: "#fffbd5",
		inset: "#0a2185",
	},
};

function impression(pen: CanvasRenderingContext2D, skin: Skin, unit: number) {
	const w = pen.canvas.width,
		h = pen.canvas.height;
	const tau = Math.PI * 2;
	pen.save();
	pen.strokeStyle =
		skin === "paper" ? "#59636b" : skin === "atlas" ? "#bcd9ff" : "#b1bfce";
	pen.lineWidth = Math.max(0.78, unit * 0.024);
	for (const side of [0, 1]) {
		pen.save();
		pen.translate(
			side ? w - unit * 0.5 : unit * 0.3,
			side ? h - unit * 0.1 : unit * 0.35,
		);
		if (side) pen.rotate(Math.PI);
		const reach = Math.min(h * 0.49, unit * 6.1);
		if (skin === "atlas") {
			for (let k = 0; k < 25; k++) {
				pen.beginPath();
				const t = k / 25;
				pen.globalAlpha = (1 - t) * 0.17;
				for (let j = 0; j <= 128; j++) {
					const a = (tau * j) / 128;
					const r =
						reach *
						(0.14 + t) *
						(0.94 +
							0.17 * Math.cos(4 * a + 0.7 * t) +
							0.133 * Math.sin(7 * a + side + 0.93 * t) +
							0.04 * Math.cos(16 * a - 4 * t));
					pen.lineTo(Math.cos(a) * r * 1.3, Math.sin(a) * r);
				}
				pen.stroke();
			}
		} else {
			// Engine-turned rosette behind a graduated quarter arc.
			for (let i = 0; i < 19; i++) {
				pen.globalAlpha = 0.086;
				pen.beginPath();
				for (let j = 0; j <= 256; j++) {
					const a = (j / 256) * Math.PI;
					const r =
						reach *
						(0.45 + 0.012 * i + 0.16 * Math.cos(9 * a + 0.133 * i + side));
					pen.lineTo(Math.cos(a) * r, Math.sin(a) * r);
				}
				pen.stroke();
			}
			pen.globalAlpha = 0.16;
			for (const r of [0.27, 0.865, 0.891, 1]) {
				pen.beginPath();
				pen.arc(0, 0, r * reach, 0, tau);
				pen.stroke();
			}
			pen.beginPath();
			for (let i = 0; i <= 90; i++) {
				const a = (i * tau) / 300;
				const x = reach * Math.cos(a),
					y = reach * Math.sin(a);
				const inset = i % 5 ? 0.966 : 0.91;
				pen.moveTo(x * 0.99, y * 0.99);
				pen.lineTo(x * inset, y * inset);
			}
			pen.stroke();
		}
		pen.restore();
	}
	pen.restore();
}

// Keep the graticule on a static canvas; only the moving pieces redraw.
export function engrave(canvas: HTMLCanvasElement, game: Game, skin: Skin) {
	const pen = canvas.getContext("2d")!;
	const palette = colors[skin];
	const w = canvas.width,
		h = canvas.height;
	const dx = w / game.width,
		dy = h / game.height;
	const hair = Math.max(1, Math.round(dx / 39));
	pen.fillStyle = palette.board;
	pen.fillRect(0, 0, w, h);
	const bevel = pen.createLinearGradient(0, 0, w * 0.28, h);
	bevel.addColorStop(0, "rgba(255,255,255,.028)");
	bevel.addColorStop(0.45, "rgba(255,255,255,0)");
	bevel.addColorStop(1, "rgba(0,0,0,.062)");
	pen.fillStyle = bevel;
	pen.fillRect(0, 0, w, h);
	impression(pen, skin, dx);
	const rect = (x: number, y: number, a: number, b: number) =>
		pen.fillRect(Math.round(x), Math.round(y), Math.round(a), Math.round(b));
	for (let i = 0; i <= game.width; i++) {
		pen.fillStyle = i % 4 ? palette.minor : palette.major;
		rect(i * dx, 0, hair, h);
	}
	for (let j = 0; j <= game.height; j++) {
		pen.fillStyle = j % 4 ? palette.minor : palette.major;
		rect(0, j * dy, w, hair);
	}
	pen.fillStyle = palette.edge;
	for (let i = 0; i <= game.width; i++) {
		const depth = dx * (i % 4 ? 0.08 : 0.19);
		rect(i * dx, 0, hair, depth);
		rect(i * dx, h - depth, hair, depth);
	}
	for (let j = 1; j < game.height; j++) {
		const depth = dx * (j % 4 ? 0.08 : 0.19);
		rect(0, j * dy, depth, hair);
		rect(w - depth, j * dy, depth, hair);
	}
	pen.globalAlpha = 0.6;
	for (let x = 4; x < game.width; x += 4)
		for (let y = 4; y < game.height; y += 4) {
			rect(dx * (x - 0.067), y * dy, dx * 0.134, hair);
			rect(x * dx, dy * (y - 0.067), hair, dy * 0.134);
		}
	pen.globalAlpha = 0.42;
	pen.strokeStyle = palette.edge;
	pen.lineWidth = hair;
	pen.strokeRect(hair / 2, hair / 2, w - hair, h - hair);
	pen.globalAlpha = 1;
	pen.fillStyle = skin === "paper" ? "#625c57" : palette.accent;
	for (const x of [0, w])
		for (const y of [0, h]) {
			rect(x ? x - dx * 0.51 : 0, y ? y - hair * 2 : 0, dx * 0.51, hair * 2);
			rect(x ? x - hair * 2 : 0, y ? y - dy * 0.51 : 0, hair * 2, dy * 0.51);
		}
}

export function flatRenderer(
	host: HTMLElement,
	game: Game,
	skin: Skin,
): Renderer {
	const canvas = document.createElement("canvas");
	host.append(canvas);
	const g = canvas.getContext("2d")!;
	const palette = colors[skin];
	const disk = (x: number, y: number, r: number, fill: string) => {
		g.fillStyle = fill;
		g.beginPath();
		g.arc(x, y, r, 0, Math.PI * 2);
		g.fill();
	};
	return {
		size(w, h, ratio) {
			canvas.width = Math.round(w * ratio);
			canvas.height = Math.round(h * ratio);
		},
		draw({ body, target, bonus }) {
			g.setTransform(
				canvas.width / game.width,
				0,
				0,
				canvas.height / game.height,
				0,
				0,
			);
			g.clearRect(0, 0, game.width, game.height);
			g.lineCap = g.lineJoin = "round";
			g.beginPath();
			for (const part of body) g.lineTo(part.x, part.y);
			g.strokeStyle = "#a37945";
			g.lineWidth = 0.44;
			g.stroke();
			for (let i = body.length - 1; i >= 0; i--) {
				const { x, y, scale, angle } = body[i];
				g.save();
				g.translate(x, y);
				g.rotate(angle);
				g.scale(scale, scale);
				g.beginPath();
				g.roundRect(-0.44, -0.406, 0.89, 0.812, 0.24);
				g.fillStyle = palette.body;
				g.fill();
				if (i === 0) {
					for (const s of [-1, 1]) {
						disk(0.155, 0.19 * s, 0.1, "#141517");
						disk(0.18, 0.19 * s - 0.023, 0.03, "white");
					}
				} else {
					g.fillStyle = palette.accent;
					g.fillRect(-0.33, -0.25, 0.048, 0.5);
				}
				g.restore();
			}
			if (!target) return;
			const { x, y } = target;
			if (bonus) {
				g.beginPath();
				for (let j = 0; j < 10; j++) {
					const r = j % 2 ? 0.24 : 0.47,
						t = (j * Math.PI) / 5;
					g.lineTo(x + r * Math.sin(t), y - r * Math.cos(t));
				}
				g.closePath();
				g.fillStyle = "#ffba27";
				g.fill();
			} else {
				disk(x, y + 0.05, 0.375, "#ef1831");
				disk(x - 0.114, y - 0.095, 0.078, "#ffb4ac");
				g.fillStyle = "#7bbb27";
				g.beginPath();
				g.ellipse(x + 0.11, y - 0.345, 0.157, 0.075, -0.5, 0, 2 * Math.PI);
				g.fill();
			}
		},
		dispose() {
			canvas.remove();
		},
	};
}
