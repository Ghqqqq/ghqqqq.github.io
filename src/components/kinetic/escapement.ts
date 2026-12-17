import * as T from "three";
import type { shanghaiTime } from "./shanghai";

const tau = Math.PI * 2;
type Metal = T.MeshStandardMaterial;

function scalloped(shape: T.Shape, depth: number, width: number) {
	return new T.ExtrudeGeometry(shape, {
		depth,
		curveSegments: 24,
		bevelThickness: width,
		bevelSize: width,
		bevelSegments: 3,
	}).translate(0, 0, -depth / 2);
}

export function escapeWheel() {
	const dial = new T.Shape();
	for (let i = 0; i < 20; i++) {
		const phase = (i * tau) / 20;
		if (i === 0) dial.moveTo(0.119, 0);
		for (const [a, r] of [
			[0.037, 0.123],
			[0.102, 0.154],
			[0.147, 0.154],
			[0.14, 0.125],
			[0.202, 0.119],
			[tau / 20, 0.119],
		])
			dial.lineTo(Math.cos(phase + a) * r, Math.sin(phase + a) * r);
	}
	dial.closePath();
	for (let i = 0; i < 5; i++) {
		const start = (i * tau) / 5,
			end = ((i + 1) * tau) / 5;
		const hole = new T.Path();
		hole.absarc(0, 0, 0.104, start + 0.074, end - 0.074, false);
		hole.absarc(0, 0, 0.034, end - 0.31, start + 0.31, true);
		hole.closePath();
		dial.holes.push(hole);
	}
	return scalloped(dial, 0.009, 0.0028);
}

export function escapement(
	pivot: T.Group,
	spin: T.Group,
	radius: number,
	steel: Metal,
	bronze: Metal,
	carbon: Metal,
	solid: Set<Metal>,
) {
	const needle = new T.MeshStandardMaterial({
		color: 0xff4615,
		emissive: 0xa31601,
		roughness: 0.2,
		metalness: 0.53,
	});
	solid.add(needle);
	const track = new T.Group(),
		hand = new T.Group(),
		casework = new T.Group();
	const wheel = new T.Group(),
		pallet = new T.Group();
	spin.add(casework);
	casework.position.set(radius, 0, 0.202);
	casework.add(wheel, pallet);
	pivot.add(track);
	track.add(hand);

	function piece(
		group: T.Group,
		geo: T.BufferGeometry,
		finish: Metal,
		x: number,
		y: number,
		z: number,
	) {
		const item = new T.Mesh(geo, finish);
		item.position.set(x, y, z);
		group.add(item);
		return item;
	}
	function concentric(
		group: T.Group,
		r: number,
		tube: number,
		z: number,
		finish: Metal,
	) {
		piece(
			group,
			new T.TorusGeometry(r, tube, 8, r > 1 ? 320 : 56),
			finish,
			0,
			0,
			z,
		);
	}
	function spindle(
		group: T.Group,
		r: number,
		h: number,
		z: number,
		finish: Metal,
	) {
		return piece(
			group,
			new T.CylinderGeometry(r, r, h, 48).rotateX(Math.PI / 2),
			finish,
			0,
			0,
			z,
		);
	}
	function radial(
		group: T.Group,
		geometry: T.BufferGeometry,
		finish: Metal,
		count: number,
		r: number,
		z: number,
		major = false,
	) {
		const batch = new T.InstancedMesh(geometry, finish, count);
		const obj = new T.Object3D();
		for (let i = 0; i < count; i++) {
			const a = (tau * i) / count;
			obj.position.set(r * Math.cos(a), r * Math.sin(a), z);
			obj.rotation.z = a;
			if (major && i % 5 === 0) obj.scale.set(1.76, 1.9, 1);
			else obj.scale.setScalar(1);
			obj.updateMatrix();
			batch.setMatrixAt(i, obj.matrix);
		}
		group.add(batch);
	}

	// The seconds scale does not spin with the research jewels.
	concentric(track, radius + 0.274, 0.009, 0.13, bronze);
	radial(
		track,
		new T.BoxGeometry(0.062, 0.014, 0.018),
		steel,
		60,
		radius + 0.226,
		0.13,
		true,
	);
	const pointer = new T.Shape();
	pointer.moveTo(-0.016, -0.31);
	pointer.lineTo(0.016, -0.31);
	pointer.lineTo(0.034, 0.12);
	pointer.lineTo(0, 0.364);
	pointer.lineTo(-0.034, 0.12);
	pointer.closePath();
	piece(
		hand,
		new T.ExtrudeGeometry(pointer, {
			depth: 0.018,
			bevelSize: 0.003,
			bevelThickness: 0.004,
			bevelSegments: 2,
		}),
		needle,
		0,
		radius,
		0.291,
	);
	piece(
		hand,
		new T.TorusGeometry(0.052, 0.014, 10, 36),
		needle,
		0,
		radius - 0.354,
		0.298,
	);
	piece(
		hand,
		new T.BoxGeometry(0.009, 0.246, 0.005),
		steel,
		0,
		radius - 0.052,
		0.317,
	);
	piece(
		hand,
		new T.BoxGeometry(0.061, 0.038, 0.188),
		bronze,
		0,
		radius + 0.223,
		0.21,
	);

	// Open-work wheel on the outer trunnion, with a fork spanning two teeth.
	spindle(casework, 0.237, 0.047, 0.006, carbon);
	concentric(casework, 0.226, 0.013, 0.035, steel);
	concentric(casework, 0.202, 0.006, 0.035, bronze);
	wheel.position.set(-0.042, 0, 0.046);
	piece(wheel, escapeWheel(), bronze, 0, 0, 0);
	concentric(wheel, 0.113, 0.002, 0.006, steel);
	radial(wheel, new T.SphereGeometry(0.004, 10, 6), steel, 5, 0.091, 0.006);
	for (const r of [0.17, 0.18, 0.191])
		concentric(casework, r, 0.0012, 0.031, bronze);
	spindle(wheel, 0.031, 0.019, 0.008, steel);
	concentric(wheel, 0.027, 0.004, 0.017, bronze);
	piece(
		wheel,
		new T.SphereGeometry(0.019, 12, 7),
		needle,
		0,
		0,
		0.017,
	).scale.z = 0.68;
	concentric(wheel, 0.018, 0.002, 0.02, steel);
	spindle(wheel, 0.006, 0.012, 0.026, steel);
	pallet.position.set(0.146, 0, 0.066);
	const fork = new T.Shape();
	fork.moveTo(-0.074, 0.063);
	fork.quadraticCurveTo(0.044, 0, -0.074, -0.063);
	fork.lineTo(-0.075, -0.049);
	fork.quadraticCurveTo(0.016, 0, -0.075, 0.049);
	fork.closePath();
	piece(pallet, scalloped(fork, 0.008, 0.0031), steel, 0, 0, 0);
	for (const side of [-1, 1]) {
		piece(
			pallet,
			new T.BoxGeometry(0.021, 0.014, 0.022),
			needle,
			-0.063,
			0.053 * side,
			-0.003,
		).rotation.z = -0.36 * side;
	}
	spindle(pallet, 0.022, 0.022, 0.003, bronze);
	concentric(pallet, 0.019, 0.003, 0.014, steel);
	spindle(pallet, 0.009, 0.009, 0.015, carbon);
	piece(pallet, new T.BoxGeometry(0.014, 0.003, 0.004), steel, 0, 0, 0.02);
	return {
		casework,
		tick(time: ReturnType<typeof shanghaiTime>) {
			hand.rotation.z = time.hand;
			wheel.rotation.z = time.wheel;
			pallet.rotation.z = time.fork;
		},
	};
}
