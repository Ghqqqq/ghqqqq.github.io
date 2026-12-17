import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { createRenderer } from "../renderer";
import type { Pose, Renderer, Skin } from "./board";
import type { Game } from "./game";
import { segments } from "./segments";

const tau = 2 * Math.PI;

// Revolved, slightly lobed crown and indented stem. Y is up in model space.
function rubyApple() {
	const samples = [],
		index = [];
	for (let i = 0; i <= 12; i++) {
		const t = (i * Math.PI) / 12;
		for (let j = 0; j < 18; j++) {
			const a = (tau * (j + (i % 2) * 0.5)) / 18;
			const r =
				0.381 *
				Math.sin(t) *
				(1 + 0.14 * Math.cos(t)) *
				(1 + 0.041 * Math.cos(a * 5));
			const y =
				0.367 * Math.cos(t) -
				0.097 * Math.exp(-t * t * 9) +
				0.05 * Math.exp(-((t - Math.PI) ** 2) * 9);
			samples.push(r * Math.cos(a), y, 0.89 * r * Math.sin(a));
			if (i === 12) continue;
			const k = i * 18 + j,
				n = i * 18 + ((j + 1) % 18);
			index.push(k, n, k + 18, n, n + 18, k + 18);
		}
	}
	const shape = new T.BufferGeometry();
	shape.setAttribute("position", new T.Float32BufferAttribute(samples, 3));
	shape.setIndex(index);
	const fruit = shape.toNonIndexed();
	fruit.computeVertexNormals();
	shape.dispose();
	return fruit;
}

function reward() {
	const s = new T.Shape();
	for (let i = 0; i < 10; i++) {
		const a = (tau * i) / 10,
			r = i % 2 ? 0.211 : 0.417;
		if (!i) s.moveTo(0, r);
		else s.lineTo(Math.sin(a) * r, Math.cos(a) * r);
	}
	s.closePath();
	return new T.ExtrudeGeometry(s, {
		depth: 0.072,
		bevelSize: 0.044,
		bevelThickness: 0.078,
		bevelSegments: 2,
	});
}

export function modelRenderer(
	host: HTMLElement,
	game: Game,
	skin: Skin,
	failed: () => void,
): Renderer | null {
	const renderer = createRenderer(T.WebGLRenderer, true);
	if (!renderer) return null;
	const scene = new T.Scene();
	const camera = new T.OrthographicCamera(
		0,
		game.width,
		game.height,
		0,
		0.1,
		18,
	);
	camera.position.z = 10;
	renderer.toneMapping = T.NeutralToneMapping;
	const atlas = skin === "atlas",
		light = skin === "paper";
	const max = game.width * game.height;
	const bodyTint = atlas ? 0xeafa42 : 0xff4a0e;
	const onyx = 0x080e16;
	const metal = atlas ? 0xc2defa : 0xffc779;
	function finish(color: number, roughness = 0.32, metalness = 0.1) {
		return new T.MeshStandardMaterial({ color, metalness, roughness });
	}
	const enamel = finish(bodyTint, 0.239, 0.19);
	const gold = finish(metal, 0.25, 0.52);
	const carbon = finish(onyx, 0.46, 0.32);
	const white = new T.MeshBasicMaterial({ color: 0xfff9ee });
	const sun = new T.DirectionalLight(0xfff4e6, 2.42);
	sun.position.set(-3.5, 6.3, 5.1);
	const side = new T.DirectionalLight(0xd8f2ff, 1.34);
	side.position.set(4, 3, -1);
	const bounce = new T.DirectionalLight(0xffb671, 0.78);
	bounce.position.set(-0.6, -4.5, 0.3);
	scene.add(sun, side, bounce, new T.HemisphereLight(0xf2f6ff, 0xffddd1, 1.14));

	function part(
		parent: T.Object3D,
		geometry: T.BufferGeometry,
		material: T.Material,
		x = 0,
		y = 0,
		z = 0,
	) {
		const mesh = new T.Mesh(geometry, material);
		mesh.position.set(x, y, z);
		parent.add(mesh);
		return mesh;
	}
	function batch(geometry: T.BufferGeometry, material: T.Material) {
		const pieces = new T.InstancedMesh(geometry, material, max);
		pieces.instanceMatrix.setUsage(T.DynamicDrawUsage);
		pieces.frustumCulled = false;
		scene.add(pieces);
		return pieces;
	}
	const sleeves = segments(max, game.height, atlas);
	scene.add(sleeves.mesh);
	const shadow = batch(
		new T.PlaneGeometry(1.6, 1.49),
		new T.ShaderMaterial({
			vertexShader: `varying vec2 v;void main(){
			v=uv*2.-1.;
			gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
		}`,
			fragmentShader: `varying vec2 v;void main(){
			float k=length(max(abs(v)-.21,0.));
			gl_FragColor=vec4(.003,.003,.015,${light ? ".25" : ".72"}*(1.-smoothstep(.12,.76,k)));
		}`,
			transparent: true,
			depthWrite: false,
		}),
	);
	const head = new T.Group();
	const globe = new T.SphereGeometry(1, 22, 14);
	scene.add(head);
	part(
		head,
		new RoundedBoxGeometry(1.08, 0.967, 0.691, 4, 0.305),
		enamel,
		0.008,
		0,
		0.014,
	);
	part(
		head,
		new RoundedBoxGeometry(0.109, 0.802, 0.608, 3, 0.05),
		gold,
		-0.46,
		0,
		0.003,
	);
	for (const sign of [-1, 1]) {
		part(head, globe, gold, 0.146, sign * 0.229, 0.318).scale.set(
			0.177,
			0.166,
			0.103,
		);
		part(head, globe, carbon, 0.152, sign * 0.229, 0.345).scale.set(
			0.146,
			0.137,
			0.103,
		);
		part(head, globe, white, 0.185, sign * 0.229 + 0.03, 0.439).scale.set(
			0.043,
			0.047,
			0.016,
		);
		part(head, globe, carbon, 0.43, sign * 0.096, 0.225).scale.set(
			0.032,
			0.021,
			0.025,
		);
		part(head, globe, gold, -0.26, sign * 0.376, 0.159).scale.set(
			0.06,
			0.024,
			0.038,
		);
	}
	const tongue = new T.Group();
	tongue.position.x = 0.49;
	head.add(tongue);
	const berry = finish(0xf81840, 0.26, 0.07);
	part(tongue, new T.BoxGeometry(0.14, 0.042, 0.032), berry, 0.068);
	for (const sign of [-1, 1])
		part(
			tongue,
			new T.BoxGeometry(0.124, 0.04, 0.032),
			berry,
			0.175,
			0.034 * sign,
		).rotation.z = sign * 0.58;
	const food = new T.Group();
	const apple = new T.Group();
	const gem = finish(0xf31636, 0.196, 0.21);
	gem.emissive.setHex(0x510616);
	part(apple, rubyApple(), gem, 0, -0.062, 0);
	part(
		apple,
		new T.CylinderGeometry(0.018, 0.03, 0.183, 8),
		gold,
		-0.012,
		0.275,
		0.012,
	).rotation.z = 0.27;
	part(apple, globe, finish(0x97ce42, 0.26), 0.113, 0.342, 0.016).scale.set(
		0.153,
		0.069,
		0.054,
	);
	apple.children[2].rotation.z = 0.52;
	const star = part(food, reward(), finish(0xffb316, 0.255, 0.35));
	food.add(apple);
	scene.add(food);
	// Four locator ticks are confined to the food cell, not the whole grid.
	const tick = new T.BoxGeometry(0.095, 0.028, 0.013);
	const locator = new T.Group();
	const markers = new T.MeshBasicMaterial({
		color: light ? 0x9e2213 : 0xffddb0,
	});
	for (let i = 0; i < 4; i++) {
		const a = (i * tau) / 4 + tau / 8;
		part(
			locator,
			tick,
			markers,
			0.52 * Math.cos(a),
			0.52 * Math.sin(a),
		).rotation.z = a;
	}
	food.add(locator);
	const matrix = new T.Object3D();
	const burst = new T.InstancedMesh(
		new T.BoxGeometry(0.117, 0.031, 0.022),
		markers,
		8,
	);
	burst.frustumCulled = false;
	scene.add(burst);
	function instance(
		item: T.InstancedMesh,
		index: number,
		p: Pose,
		dx: number,
		z: number,
		stretch = 1,
	) {
		const a = -p.angle;
		matrix.position.set(
			p.x + dx * p.scale * Math.cos(a),
			game.height - p.y + dx * p.scale * Math.sin(a),
			z,
		);
		matrix.rotation.z = a;
		matrix.scale.set(p.scale * stretch, p.scale, p.scale);
		matrix.updateMatrix();
		item.setMatrixAt(index, matrix.matrix);
	}
	const canvas = renderer.domElement;
	canvas.addEventListener("webglcontextlost", failed);
	host.append(canvas);
	return {
		size(w, h, dpr) {
			renderer.setDrawingBufferSize(Math.round(w), Math.round(h), dpr);
		},
		draw({ body, target, bonus, time, collected }) {
			const first = body[0];
			head.position.set(first.x, game.height - first.y, 0.439);
			head.rotation.z = -first.angle;
			head.scale.setScalar(first.scale);
			tongue.scale.x =
				(0.6 + 0.4 * Math.sin(time * 18)) *
				Math.max(0, Math.sin(time * 2.3)) ** 4;
			tongue.visible =
				first.x > 0.6 &&
				first.y > 0.6 &&
				first.x < game.width - 0.6 &&
				first.y < game.height - 0.6;
			sleeves.update(body, time);
			for (let i = 0; i < body.length; i++) {
				const p = body[i];
				instance(shadow, i, { ...p, y: p.y + 0.088 }, 0.025, 0.012);
			}
			shadow.count = body.length;
			food.visible = !!target;
			if (target) {
				food.position.set(target.x, game.height - target.y, 0.49);
				food.scale.setScalar(target.scale);
				apple.visible = !bonus;
				apple.rotation.y = 0.28 * Math.sin(time * 2);
				star.visible = bonus;
				star.rotation.z = 0.13 * Math.cos(time * 3);
				locator.rotation.z = time * 0.39;
				instance(
					shadow,
					shadow.count++,
					{ ...target, y: target.y + 0.065 },
					0,
					0.012,
				);
			}
			shadow.instanceMatrix.needsUpdate = true;
			burst.visible = collected > 0.01;
			if (burst.visible) {
				for (let j = 0; j < 8; j++) {
					const a = (j * tau) / 8 + 0.25;
					const r = 0.55 + 0.42 * (1 - collected);
					matrix.position.set(
						first.x + r * Math.cos(a),
						game.height - first.y + r * Math.sin(a),
						0.9,
					);
					matrix.rotation.z = a;
					matrix.scale.setScalar(collected * 1.6);
					matrix.updateMatrix();
					burst.setMatrixAt(j, matrix.matrix);
				}
				burst.instanceMatrix.needsUpdate = true;
			}
			renderer.render(scene, camera);
		},
		dispose() {
			canvas.removeEventListener("webglcontextlost", failed);
			const geometries = new Set<T.BufferGeometry>(),
				materials = new Set<T.Material>();
			scene.traverse((object) => {
				if (object instanceof T.Mesh) {
					geometries.add(object.geometry);
					materials.add(object.material);
					if (object instanceof T.InstancedMesh) object.dispose();
				}
			});
			for (const geometry of geometries) geometry.dispose();
			for (const material of materials) material.dispose();
			renderer.dispose();
			if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
			canvas.remove();
		},
	};
}
