import type * as Three from "three";
import { fieldForPaper, fields, type Paper } from "./atlas-data";
import { terrainFieldWeights } from "./field-lighting";
import { orderTrailStops, routeTrailStops } from "./research-trail-path";

/** One chronology, sampled against the same illustrative relief as the markers. */
export function createResearchTrail(
	THREE: typeof Three,
	papers: Paper[],
	positions: Map<string, Three.Vector3>,
	elevation: (x: number, z: number) => number,
	quiet: Three.Vector3,
	annotations: HTMLElement,
) {
	const ordered = orderTrailStops(
		papers
			.filter((paper) => paper.selected)
			.map((paper, order) => ({
				id: paper.id,
				year: paper.year,
				field: fieldForPaper(paper) ?? "",
				order,
				x: positions.get(paper.id)!.x,
				z: positions.get(paper.id)!.z,
			})),
	);
	if (ordered.length < 2) return null;
	const horizontal = routeTrailStops(ordered);
	const lengths = [0];
	for (let i = 1; i < horizontal.length; i++)
		lengths.push(
			lengths[i - 1] +
				Math.hypot(
					horizontal[i].x - horizontal[i - 1].x,
					horizontal[i].z - horizontal[i - 1].z,
				),
		);
	class DrapedPolyline extends THREE.Curve<Three.Vector3> {
		// biome-ignore lint/complexity/noUselessConstructor: Three's protected base constructor needs a public subclass constructor.
		constructor() {
			super();
		}

		getPoint(t: number, point = new THREE.Vector3()) {
			const along = t * lengths[lengths.length - 1];
			let i = 1;
			while (i < lengths.length - 1 && lengths[i] < along) i++;
			const local = (along - lengths[i - 1]) / (lengths[i] - lengths[i - 1]);
			const a = horizontal[i - 1],
				b = horizontal[i];
			const x = THREE.MathUtils.lerp(a.x, b.x, local);
			const z = THREE.MathUtils.lerp(a.z, b.z, local);
			return point.set(x, elevation(x, z) + 0.095, z);
		}
	}
	const curve = new DrapedPolyline();
	curve.arcLengthDivisions = 2400;
	const geometry = new THREE.TubeGeometry(curve, 1000, 0.026, 6, false);
	const vertices = geometry.getAttribute("position");
	const weights = new Float32Array(vertices.count * 3);
	for (let i = 0; i < vertices.count; i++)
		weights.set(
			terrainFieldWeights(vertices.getX(i), vertices.getZ(i), fields),
			i * 3,
		);
	geometry.setAttribute(
		"fieldWeights",
		new THREE.Float32BufferAttribute(weights, 3),
	);
	const material = new THREE.ShaderMaterial({
		transparent: true,
		depthWrite: false,
		uniforms: {
			clock: { value: 0 },
			quiet: { value: quiet },
			strength: { value: 1 },
			color: { value: new THREE.Color(0xf5ff65) },
		},
		vertexShader: `
			attribute vec3 fieldWeights;
			varying vec3 regionWeights; varying float pathPosition;
			void main() {
				regionWeights = fieldWeights; pathPosition = uv.x;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}`,
		fragmentShader: `
			uniform float clock; uniform vec3 quiet;
			uniform float strength; uniform vec3 color;
			varying vec3 regionWeights; varying float pathPosition;
			void main() {
				float dim = smoothstep(0.08, 0.92, dot(regionWeights, quiet));
				float stream = pow(1.0 - fract(pathPosition - clock * 0.035), 22.0);
				gl_FragColor = vec4(color, mix(0.64 + stream * 0.36, 0.13, dim) * strength);
				#include <colorspace_fragment>
			}`,
	});
	const group = new THREE.Group();
	const path = new THREE.Mesh(geometry, material);
	// The relief is transparent too; draw its ink after the terrain, retaining depth testing.
	path.renderOrder = 2;
	group.add(path);
	const traveler = new THREE.Mesh(
		new THREE.SphereGeometry(0.075, 12, 8),
		new THREE.MeshBasicMaterial({ color: 0xf5ff65, fog: false }),
	);
	group.add(traveler);
	const years = ordered.flatMap((paper, index) => {
		if (index && ordered[index - 1].year === paper.year) return [];
		const label = document.createElement("span");
		label.className = "research-trail-year";
		label.textContent = String(paper.year);
		label.dataset.trailYear = String(paper.year);
		label.setAttribute("aria-hidden", "true");
		label.hidden = true;
		annotations.append(label);
		return [{ label, point: positions.get(paper.id)! }];
	});
	return {
		group,
		update(time: number, visible: boolean) {
			group.visible = visible;
			material.uniforms.clock.value = time;
			traveler.position.copy(curve.getPointAt((time * 0.035) % 1));
		},
		project(
			camera: Three.Camera,
			visible: boolean,
			bounds: DOMRect | undefined,
		) {
			const placed: { x: number; y: number }[] = [];
			for (const { label, point } of years) {
				const p = point.clone().project(camera);
				const x = (p.x * 0.5 + 0.5) * innerWidth;
				const y = (-p.y * 0.5 + 0.5) * innerHeight;
				label.hidden =
					!visible ||
					!bounds ||
					p.z > 1 ||
					x < bounds.left ||
					x > bounds.right ||
					y < Math.max(72, bounds.top) ||
					y > Math.min(innerHeight - 70, bounds.bottom);
				if (label.hidden) continue;
				let top = y + 10;
				while (
					placed.some(
						(other) =>
							Math.abs(other.x - x) < 48 && Math.abs(other.y - top) < 21,
					)
				)
					top += 21;
				label.style.left = `${x + 9}px`;
				label.style.top = `${top}px`;
				placed.push({ x, y: top });
			}
		},
		dispose() {
			for (const { label } of years) label.remove();
		},
	};
}
