import * as T from "three";
import { cutaway, draftingRing } from "./drafting";
import { corundum, jewelCut, latheFinish, seatShadows } from "./optics";
import { traces } from "./traces";
import { windings } from "./windings";

const tau = Math.PI * 2;
const metal = (color: number, roughness = 0.23, metalness = 0.94) =>
	new T.MeshStandardMaterial({ color, roughness, metalness });

// A small panoramic studio map. The long strip lights make the edges readable
// through a full turn, including the parts facing away from the key light.
function studio() {
	const w = 512,
		h = 256;
	const pixels = new Float32Array(w * h * 4);
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			const u = x / w,
				v = y / h;
			const panel = (cx: number, cy: number, rx: number, ry: number) =>
				Math.exp(-(((u - cx) / rx) ** 8 + ((v - cy) / ry) ** 8));
			const sky =
				0.014 +
				0.084 * v +
				6 * panel(0.26, 0.75, 0.119, 0.091) +
				7.2 * panel(0.82, 0.46, 0.014, 0.36) +
				0.85 * panel(0.56, 0.25, 0.087, 0.07) +
				10 * panel(0.11, 0.53, 0.011, 0.23) +
				3.2 * panel(0.67, 0.62, 0.015, 0.13);
			const cool =
				1.6 * panel(0.72, 0.86, 0.184, 0.07) +
				1.3 * panel(0.38, 0.38, 0.044, 0.21);
			const warm =
				3.4 * panel(0.05, 0.32, 0.08, 0.035) +
				1.3 * panel(0.49, 0.57, 0.022, 0.24);
			pixels.set(
				[
					sky + cool * 0.39 + warm,
					sky + cool * 0.66 + warm * 0.38,
					sky * 1.025 + cool + warm * 0.18,
					1,
				],
				4 * (y * w + x),
			);
		}
	const map = new T.DataTexture(pixels, w, h, T.RGBAFormat, T.FloatType);
	map.mapping = T.EquirectangularReflectionMapping;
	map.needsUpdate = true;
	return map;
}

// Engraving UVs run once around the circumference, including the seam.
function engraving(index: number, mobile: boolean, label: string) {
	const canvas = document.createElement("canvas");
	canvas.width = mobile ? 2048 : 4096;
	canvas.height = 96;
	const ctx = canvas.getContext("2d")!;
	const light = index !== 1;
	ctx.fillStyle = light ? "#e2e2df" : "#191c23";
	ctx.fillRect(0, 0, canvas.width, 96);
	ctx.scale(canvas.width / 4096, 1);
	ctx.textAlign = "center";
	ctx.font = "bold 35px monospace";
	for (let n = 0; n < 240; n++) {
		const long = n % 10 === 0;
		const x = (n * 4096) / 240;
		ctx.fillStyle = n % 60 === 0 ? "#ff450c" : light ? "#121315" : "#f6f5e9";
		ctx.fillRect(
			x,
			long ? 1 : 4,
			long ? 6 : 3,
			long ? 42 : n % 5 === 0 ? 31 : 18,
		);
		if (long)
			ctx.fillText(
				String(((n / 10 + 8 * index) % 24) * 15).padStart(3, "0"),
				x + 39,
				77,
			);
	}
	ctx.font = "600 37px monospace";
	const inscription = `0${index + 1} / ${label.toUpperCase()}`;
	for (let i = 0; i < 2; i++) {
		const x = 846 + 2048 * i;
		const width = ctx.measureText(inscription).width + 116;
		ctx.fillStyle = light ? "#e2e2df" : "#191c23";
		ctx.fillRect(x - width / 2, 31, width, 65);
		ctx.fillStyle = light ? "#101115" : "#f5eee0";
		ctx.fillText(inscription, x, 77);
		ctx.fillStyle = "#ff450c";
		for (const sign of [-1, 1])
			ctx.fillRect(x + sign * (width / 2 - 23), 48, 8, 28);
	}
	// Short, shallow strokes parallel to the turning direction. Keep them
	// in the same mipmapped texture as the type, so they fade at a distance.
	for (let k = 1; k <= 2400; k++) {
		const h = Math.sin(k * 87.134) * 1185.33;
		const x = (h - Math.floor(h)) * 4096;
		ctx.fillStyle = k % 2 ? "rgba(255,255,255,0.11)" : "rgba(0,0,0,0.081)";
		ctx.fillRect(x, (k * 29) % 96, 24 + ((k * 17) % 196), 1);
	}
	const tex = new T.CanvasTexture(canvas);
	tex.colorSpace = T.SRGBColorSpace;
	tex.anisotropy = 8;
	tex.wrapS = T.RepeatWrapping;
	return tex;
}

function mesh<G extends T.BufferGeometry, M extends T.Material>(
	parent: T.Object3D,
	shape: G,
	material: M,
) {
	const object = new T.Mesh(shape, material);
	parent.add(object);
	return object;
}

function rim(
	parent: T.Object3D,
	r: number,
	tube: number,
	z: number,
	m: T.Material,
) {
	const object = mesh(parent, new T.TorusGeometry(r, tube, 8, 180), m);
	object.position.z = z;
	return object;
}

// A revolved section with bevels on the inner and outer edges.
function turnedPart(r: number, w: number, d: number, bevel: number) {
	const profile = [
		[r + w - bevel, -d],
		[r + w, -d + bevel],
		[r + w, d - bevel],
		[r + w - bevel, d],
		[r - w + bevel, d],
		[r - w, d - bevel],
		[r - w, -d + bevel],
		[r - w + bevel, -d],
		[r + w - bevel, -d],
	];
	return new T.LatheGeometry(
		profile.map(([x, y]) => new T.Vector2(x, y)),
		192,
	).rotateX(Math.PI / 2);
}

function bearing(
	parent: T.Object3D,
	r: number,
	angle: number,
	steel: T.Material,
	ink: T.Material,
	back: T.Material,
) {
	const pivot = new T.Group();
	pivot.rotation.z = angle;
	pivot.position.set(r * Math.cos(angle), r * Math.sin(angle), 0);
	parent.add(pivot);
	mesh(
		pivot,
		new T.CylinderGeometry(0.172, 0.172, 0.325, 32).rotateX(Math.PI / 2),
		ink,
	);
	rim(pivot, 0.136, 0.035, 0.167, steel);
	mesh(
		pivot,
		new T.CylinderGeometry(0.11, 0.11, 0.032, 32).rotateX(Math.PI / 2),
		steel,
	).position.z = 0.17;
	mesh(pivot, new T.BoxGeometry(0.15, 0.029, 0.008), ink).position.z = 0.188;
	mesh(
		pivot,
		new T.CylinderGeometry(0.105, 0.105, 0.04, 32).rotateX(Math.PI / 2),
		back,
	).position.z = -0.166;
}

function knurl(
	parent: T.Group,
	radius: number,
	color: T.Material,
	count: number,
	side: number,
) {
	const teeth = new T.InstancedMesh(
		new T.BoxGeometry(0.092, (tau * radius * 0.56) / count, 0.085),
		color,
		count,
	);
	const pen = new T.Object3D();
	for (let i = 0; i < count; i++) {
		const a = (tau * i) / count;
		pen.position.set(radius * Math.cos(a), radius * Math.sin(a), 0.052 * side);
		pen.rotation.z = a;
		pen.updateMatrix();
		teeth.setMatrixAt(i, pen.matrix);
	}
	parent.add(teeth);
}

export function instrument(
	fields: { count: number; label: string }[],
	mobile: boolean,
) {
	const scene = new T.Scene();
	const env = studio();
	scene.environment = env;
	const key = new T.DirectionalLight(0xfff9ec, 2.2);
	key.position.set(-3, 5, 4);
	const edge = new T.DirectionalLight(0xdbe6ff, 3.3);
	edge.position.set(2, 4, -3);
	const rig = new T.Group();
	const bounce = new T.PointLight(0xff4613, 7.3, 5.4, 2);
	rig.add(bounce);
	scene.add(rig, key, edge, new T.HemisphereLight(0xffffff, 0xffeee1, 0.21));
	const { brush, grain } = latheFinish();
	const steel = brush(0xeeeae5, 0.155, 0.96);
	const tin = brush(0xc4cbd6, 0.205);
	const enamel = brush(0x1b1d23, 0.195, 0.68);
	tin.vertexColors = enamel.vertexColors = true;
	const bronze = metal(0xffad64, 0.24);
	const copper = metal(0xe87432, 0.24);
	const carbon = metal(0x22252b, 0.22, 0.65);
	const ruby = corundum();
	const brilliant = jewelCut();
	const { knot, contours, phase, shades, weave } = windings(mobile);
	rig.add(knot);
	const solid = new Set<T.MeshStandardMaterial>([
		knot.material,
		steel,
		tin,
		enamel,
		carbon,
		bronze,
		copper,
		ruby,
	]);
	const drawings = [contours];
	const rings = fields.map(({ count, label }, i) => {
		const pivot = new T.Group(),
			spin = new T.Group();
		rig.add(pivot);
		pivot.add(spin);
		const radius = [3.09, 2.63, 2.18][i];
		shades[i].radius.value = radius;
		const band = i === 1 ? enamel : tin;
		mesh(
			spin,
			seatShadows(turnedPart(radius, 0.115, 0.15, 0.023), radius, count),
			band,
		);
		const scaleMaterial = brush(i === 2 ? 0xffbb8a : 0xffffff, 0.26, 0.65);
		scaleMaterial.vertexColors = true;
		solid.add(scaleMaterial);
		scaleMaterial.map = engraving(i, mobile, label);
		const scale = mesh(
			spin,
			seatShadows(
				new T.CylinderGeometry(
					radius + 0.116,
					radius + 0.116,
					0.204,
					240,
					1,
					true,
				).rotateX(Math.PI / 2),
				radius,
				count,
			),
			scaleMaterial,
		);
		rim(spin, radius - 0.105, 0.022, 0, copper);
		if (i === 0) {
			knurl(spin, radius - 0.153, bronze, 180, 1);
			rim(spin, radius - 0.195, 0.017, 0.052, steel);
			rim(spin, radius + 0.159, 0.019, 0.148, bronze);
		} else if (i === 1) {
			knurl(spin, radius - 0.149, copper, 96, -1);
			rim(spin, radius - 0.19, 0.024, -0.052, bronze);
			rim(spin, radius - 0.17, 0.017, 0.071, bronze);
		} else {
			rim(spin, radius - 0.119, 0.026, 0.081, bronze);
		}
		for (const sign of [-1, 1]) {
			rim(spin, radius + 0.103, 0.021, 0.135 * sign, steel);
			rim(spin, radius - 0.096, 0.016, 0.143 * sign, steel);
			rim(spin, radius - 0.052, 0.009, 0.15 * sign, i === 1 ? bronze : carbon);
		}
		const stamp = new T.InstancedMesh(
			new T.BoxGeometry(0.057, 0.014, 0.012),
			i === 1 ? steel : carbon,
			120,
		);
		const pen = new T.Object3D();
		for (let j = 0; j < 120; j++) {
			const angle = (tau * j) / 120;
			pen.scale.x = j % 5 === 0 ? 1.75 : 1;
			const r = radius + (j % 5 === 0 ? 0.031 : 0.057);
			pen.position.set(r * Math.cos(angle), r * Math.sin(angle), 0.151);
			pen.rotation.z = angle;
			pen.updateMatrix();
			stamp.setMatrixAt(j, pen.matrix);
		}
		spin.add(stamp);
		for (const angle of [0, Math.PI])
			bearing(spin, radius, angle, steel, carbon, bronze);
		const lines = draftingRing(radius);
		spin.add(lines);
		drawings.push(lines);
		const nodes = Array.from({ length: count }, (_, j) => {
			const a = ((j + 0.25) / count) * tau;
			const node = new T.Group();
			node.position.set(radius * Math.cos(a), radius * Math.sin(a), 0.15);
			spin.add(node);
			rim(node, 0.12, 0.032, 0.002, carbon);
			rim(node, 0.106, 0.016, 0.031, bronze);
			rim(node, 0.138, 0.008, 0.018, steel);
			const pin = mesh(node, brilliant, ruby);
			pin.rotation.z = a;
			return { node, pin, angle: a };
		});
		const path = traces(i, radius, count, mobile);
		scene.add(path.group);
		path.uniforms.bearing.value = spin.matrixWorld;
		return {
			spin,
			pivot,
			scale,
			nodes,
			radius,
			trace: path.uniforms,
			setPrint: path.setPrint,
		};
	});
	const scan = cutaway(solid, drawings);
	const inverse = new T.Matrix4();
	knot.onBeforeRender = () => {
		rings.forEach(({ pivot }, i) => {
			shades[i].local.value.multiplyMatrices(
				inverse.copy(pivot.matrixWorld).invert(),
				knot.matrixWorld,
			);
		});
	};
	scan(0, 0, 0, true);
	const pickables: T.Mesh[] = [];
	rings.forEach((ring, i) => {
		ring.spin.traverse((child) => {
			if (child instanceof T.Mesh) {
				child.userData.field = i;
				pickables.push(child);
			}
		});
		ring.nodes.forEach(({ node }, index) => {
			node.traverse((child) => {
				child.userData.paper = index;
			});
		});
	});
	pickables.push(knot);
	return {
		scene,
		rig,
		knot,
		rings,
		pickables,
		phase,
		weave,
		light(x: number, y: number, sweep: number) {
			scene.environmentRotation.set(0.12 * y, 0.26 * x, 0.04 * x);
			key.position.set(-3 + 2.6 * x, 5 - 1.8 * y, 4);
			edge.position.set(2 + 2.4 * x, 4, -3 + 1.8 * y);
			scan.light.value = sweep;
		},
		scan,
		dispose() {
			const materials = new Set<T.Material>();
			scene.traverse((child) => {
				if (
					child instanceof T.Mesh ||
					child instanceof T.Line ||
					child instanceof T.Points
				) {
					child.geometry.dispose();
					if (child instanceof T.InstancedMesh) child.dispose();
					materials.add(child.material);
				}
			});
			for (const m of materials) {
				if (m instanceof T.MeshStandardMaterial) m.map?.dispose();
				m.dispose();
			}
			env.dispose();
			grain.dispose();
		},
	};
}
