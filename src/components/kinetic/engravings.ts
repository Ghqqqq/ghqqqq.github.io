import { Euler, Matrix4 } from "three";
import { decodePrint, printPoint } from "./fingerprint";
import { FeedbackLoop } from "./loop";

const tau = 2 * Math.PI;
const { sin, cos } = Math;

// The red meridian is one of the same parametric curves as the fine lines.
// Store the 3D samples once; animated plates only project their coordinates.
export function engraving(
	kind: number,
	code: string | undefined,
	small: boolean,
) {
	const print = code ? decodePrint(code) : null;
	const lanes = small ? 23 : 43;
	const steps = small ? 148 : 300;
	const loop = !print && kind === 0 ? new FeedbackLoop() : null;
	const points = loop?.getSpacedPoints(steps);
	const axes = loop?.computeFrenetFrames(steps, true);
	const strip = kind === 1 && !print;
	const paths = Array.from({ length: lanes + (strip ? 2 : 1) }, (_, k) => {
		const accent = k >= lanes;
		const f = accent
			? (print?.meridian ?? (k === lanes ? 0.157 : 0.843))
			: k / (strip ? lanes - 1 : lanes);
		const u = tau * f;
		const thread = new Float32Array((steps + 1) * 3);
		for (let j = 0; j <= steps; j++) {
			const t = (tau * j) / steps;
			let x = 0,
				y = 0,
				z = 0;
			if (print) {
				({ x, y, z } = printPoint(print, t, u));
			} else if (points && axes) {
				const p = points[j],
					n = axes.normals[j],
					b = axes.binormals[j];
				const a = 0.365 * cos(t + u),
					c = 0.365 * sin(t + u);
				x = p.x + n.x * a + b.x * c;
				y = p.y + n.y * a + b.y * c;
				z = p.z + n.z * a + b.z * c;
			} else if (kind === 1) {
				// One half twist: opposite edges become a single closed curve.
				const v = (f - 0.5) * 1.16;
				const a = t * 0.5 + 0.54;
				const r = 1.17 + v * cos(a);
				x = r * cos(t);
				y = r * sin(t);
				z = 0.44 * sin(2 * t) + v * sin(a);
			} else if (kind === 2) {
				const r = 1.12 + 0.29 * cos(9 * t + 0.75 * sin(u)) + 0.28 * cos(u);
				x = r * cos(t);
				y = r * sin(t);
				z = 0.33 * sin(9 * t) + 0.25 * sin(u);
			} else {
				// A closed 3:2 Lissajous orbit with an out-of-plane harmonic.
				x = 1.22 * sin(2 * t + 0.23 * cos(u));
				y = 1.12 * sin(3 * t + 0.56 + 0.32 * sin(u));
				z = 0.58 * cos(5 * t + u);
			}
			thread[j * 3] = x;
			thread[j * 3 + 1] = y;
			thread[j * 3 + 2] = z;
		}
		return { thread, accent, u };
	});
	const angles = new Euler();
	const matrix = new Matrix4();
	const view = matrix.elements;
	return function draw(
		ctx: CanvasRenderingContext2D,
		size: number,
		ink: string,
		red: string,
		t: number,
		selected: number,
		energy: number,
		entry: number,
		registration: number,
	) {
		const a = t * 0.44;
		if (print)
			angles.set(
				0.28 + print.tilt + 0.12 * sin(a),
				0.34 * cos(a * 0.74),
				print.turn + 0.1 * sin(a),
			);
		else if (kind === 0)
			angles.set(
				0.16 + (1 - registration) * 0.49 * sin(a * 0.59),
				(1 - registration) * 0.66 * sin(a * 0.77),
				-0.25 + (1 - registration) * 0.24 * sin(a * 0.47),
			);
		else if (kind === 1)
			angles.set(
				0.78 + 0.22 * sin(a * 0.58),
				-0.24 + 0.3 * sin(a * 0.87) + 0.5 * selected,
				0.29 + 0.14 * sin(a),
			);
		else if (kind === 2)
			angles.set(
				0.16 + 0.26 * sin(a * 0.63),
				0.17 * sin(a * 0.7),
				-0.18 + a * 0.08,
			);
		else
			angles.set(
				0.13 + 0.45 * sin(a * 0.68),
				0.53 * cos(a * 0.42),
				0.22 + 0.25 * sin(a * 0.8),
			);
		matrix.makeRotationFromEuler(angles);
		ctx.clearRect(0, 0, size, size);
		ctx.save();
		ctx.translate(size * 0.5, size * 0.5);
		const diameter = kind === 2 && !print ? 4.25 : 4;
		ctx.scale(size / diameter, -size / diameter);
		const factor = small ? 1.5 : 1;
		ctx.lineJoin = "round";
		for (const { thread, accent, u } of paths) {
			const harmonic = 0.68 + 0.32 * cos(a + u);
			const shear = 0.16 * sin(a);
			ctx.beginPath();
			for (let j = 0; j <= steps; j++) {
				let x = thread[3 * j],
					y = thread[3 * j + 1],
					z = thread[3 * j + 2];
				const theta = (j * tau) / steps;
				if (kind === 2 && !print && energy > 0.001) {
					const distance = Math.abs(theta - selected);
					const petal =
						1 +
						energy *
							0.16 *
							Math.max(0, 1 - Math.min(distance, tau - distance) * 2.56) ** 2;
					x *= petal;
					y *= petal;
				}
				if (kind === 3 && !print) {
					z *= harmonic;
					y += shear * x;
				}
				const depth = view[2] * x + view[6] * y + view[10] * z;
				const scale = 1 / (1 - depth * 0.067);
				const px = (view[0] * x + view[4] * y + view[8] * z) * scale;
				const py = (view[1] * x + view[5] * y + view[9] * z) * scale;
				ctx.lineTo(px, py);
			}
			ctx.strokeStyle = accent ? red : ink;
			ctx.globalAlpha = accent
				? 1
				: entry * (0.16 + 0.079 * (1 + sin(u + a * 0.55))) * (small ? 1.42 : 1);
			ctx.lineWidth = (accent ? 0.019 : 0.0075) * factor;
			ctx.stroke();
		}
		ctx.restore();
	};
}
