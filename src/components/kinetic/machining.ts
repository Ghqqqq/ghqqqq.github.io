import * as T from "three";

const tau = 2 * Math.PI;

// Each sector is cut from the front face of the turned blank. The two
// sloping walls and the bottom share a boundary with the uncut lands.
export function dialFace(r: number, dark: boolean) {
	const points: number[] = [];
	const colors: number[] = [];
	const uvs: number[] = [];
	function point(a: number, radius: number, z: number, ink: number) {
		points.push(radius * Math.cos(a), radius * Math.sin(a), z);
		uvs.push(a / tau, (radius - r) / 0.184 + 0.5);
		if (dark && ink < 0.1) colors.push(0.98, 0.73, 0.42);
		else colors.push(ink, ink, ink);
	}
	const floor = 0.134,
		top = 0.15;
	const pitch = tau / 120;
	for (let i = 0; i < 120; i++) {
		const angle = pitch * i;
		const start = r + (i % 5 ? 0.019 : -0.031);
		const half = (i % 5 ? 0.006 : 0.011) / r;
		const edges = [
			-pitch / 2,
			-half - 0.005 / r,
			-half,
			half,
			half + 0.005 / r,
			pitch / 2,
		];
		const radii = [
			r - 0.092,
			start - 0.006,
			start,
			r + 0.076,
			r + 0.082,
			r + 0.092,
		];
		function corner(u: number, v: number) {
			const low = (u === 2 || u === 3) && (v === 2 || v === 3);
			point(
				angle + edges[u],
				radii[v],
				low ? floor : top,
				low ? 0.018 : dark ? 0.04 : 1,
			);
		}
		for (let u = 0; u < 5; u++) {
			for (let v = 0; v < 5; v++) {
				corner(u, v);
				corner(u, v + 1);
				corner(u + 1, v + 1);
				corner(u, v);
				corner(u + 1, v + 1);
				corner(u + 1, v);
			}
		}
	}
	const face = new T.BufferGeometry();
	face.setAttribute("position", new T.Float32BufferAttribute(points, 3));
	face.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
	face.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
	face.computeVertexNormals();
	return face;
}

// The screwdriver slot is the space between two bevelled halves. Using
// geometry here lets the recess stay visible at a grazing angle in the loupe.
export function screw() {
	const half = new T.Shape();
	const angle = Math.asin(0.012 / 0.105);
	half.absarc(0, 0, 0.105, angle, Math.PI - angle, false);
	half.closePath();
	return new T.ExtrudeGeometry(half, {
		curveSegments: 20,
		depth: 0.017,
		bevelSegments: 3,
		bevelSize: 0.004,
		bevelThickness: 0.004,
	});
}

export function rollers(radius: number, count: number, material: T.Material) {
	const row = new T.InstancedMesh(
		new T.SphereGeometry(0.012, 10, 7),
		material,
		count,
	);
	const move = new T.Matrix4();
	for (let j = 0; j < count; j++) {
		const a = (j * tau) / count;
		row.setMatrixAt(
			j,
			move.makeTranslation(radius * Math.cos(a), radius * Math.sin(a), 0.17),
		);
	}
	return row;
}
