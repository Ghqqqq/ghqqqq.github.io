import type * as Three from "three";
import { fieldForPaper, fields, type Paper } from "./atlas-data";
import { terrainFieldWeights } from "./field-lighting";
import { orderTrailStops, routeTrailStops } from "./research-trail-path";
import { coastline } from "./survey-base";
import { surveyVertex } from "./uplift";

/** One chronology, sampled against the same illustrative relief as the markers. */
export function createResearchTrail(
	THREE: typeof Three,
	papers: Paper[],
	positions: Map<string, Three.Vector3>,
	elevation: (x: number, z: number) => number,
	quiet: Three.Vector3,
	root: HTMLElement,
	uplift: Three.Vector3,
	contourMode: Three.IUniform<number>,
	displayHeight: (x: number, z: number) => number,
	weather: Three.Vector4,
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
	const geometry = new THREE.TubeGeometry(curve, 1680, 0.046, 8, false);
	const vertices = geometry.getAttribute("position");
	const weights = new Float32Array(vertices.count * 3);
	const bed = new Float32Array(vertices.count);
	for (let i = 0; i < vertices.count; i++) {
		bed[i] = elevation(vertices.getX(i), vertices.getZ(i));
		weights.set(
			terrainFieldWeights(vertices.getX(i), vertices.getZ(i), fields),
			i * 3,
		);
	}
	geometry.setAttribute("ground", new THREE.BufferAttribute(bed, 1));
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
			until: { value: 1 },
			color: { value: new THREE.Color(0xf5ff65) },
			strokeExpand: { value: 0 },
			datum: { value: coastline },
			uplift: { value: uplift },
			contourMode,
		},
		vertexShader: `
			${surveyVertex}
			attribute float ground;
			uniform float strokeExpand;
			attribute vec3 fieldWeights;
			varying vec3 regionWeights; varying float pathPosition;
			void main() {
				regionWeights = fieldWeights; pathPosition = uv.x;
				vec3 p = position + normal * strokeExpand;
				p.y = surfaceHeight(ground, fieldWeights) + max(.03,p.y-ground);
				gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
			}`,
		fragmentShader: `
			uniform float clock; uniform vec3 quiet;
			uniform float until; uniform vec3 color;
			varying vec3 regionWeights; varying float pathPosition;
			void main() {
				if (pathPosition > until) discard;
				float dim = smoothstep(0.08, 0.92, dot(regionWeights, quiet));
				float stream = pow(1.0 - fract(pathPosition - clock * 0.035), 22.0);
				float core = smoothstep(.93, 1., pathPosition / max(.001, until));
				gl_FragColor = vec4(mix(color,vec3(1.),stream*.8), mix(.84 + max(core,stream)*.16, .13, dim));
				#include <colorspace_fragment>
			}`,
	});
	const group = new THREE.Group();
	const path = new THREE.Mesh(geometry, material);
	// The relief is transparent too; draw its ink after the terrain, retaining depth testing.
	path.renderOrder = 5;
	group.add(path);
	const backing = new THREE.Mesh(
		geometry,
		new THREE.ShaderMaterial({
			transparent: true,
			depthWrite: false,
			uniforms: {
				...material.uniforms,
				strokeExpand: { value: 0.036 },
				weather: { value: weather },
			},
			vertexShader: material.vertexShader,
			fragmentShader: `
			uniform float until;
			uniform vec4 weather;
			varying float pathPosition;
			void main(){
				if(pathPosition>until)discard;
				gl_FragColor=vec4(.009,.043,.19,weather.z*.55);
				#include <colorspace_fragment>
			}`,
		}),
	);
	backing.renderOrder = 4;
	group.add(backing);
	const traveler = new THREE.Mesh(
		new THREE.SphereGeometry(0.12, 16, 12),
		new THREE.MeshBasicMaterial({ color: 0xf5ff65, fog: false }),
	);
	group.add(traveler);
	// TubeGeometry's U is 3D arc length. Convert the horizontal route's
	// year boundaries to that space so each stop lands on the actual paper.
	const arc = curve.getLengths();
	const control = root.querySelector<HTMLInputElement>("#trail-through");
	const count = root.querySelector<HTMLOutputElement>("[data-trail-count]");
	const years = Array.from(
		root.querySelectorAll<HTMLElement>("[data-trail-year]"),
	);
	const endpoint = root.querySelector<HTMLAnchorElement>(
		"[data-trail-endpoint]",
	)!;
	const screen = new THREE.Vector3();
	const stages = years.map((label) => {
		const year = Number(label.dataset.trailYear);
		const papers = ordered.filter((stop) => stop.year <= year);
		const last = papers.at(-1)!;
		const t = lengths[horizontal.indexOf(last)] / lengths.at(-1)!;
		return {
			year,
			count: papers.length,
			id: last.id,
			end: arc[Math.round(t * (arc.length - 1))] / arc.at(-1)!,
		};
	});
	let target = 1;
	let exploring = false;
	function change(syncURL = false) {
		if (!control || !count) return;
		const index = control.valueAsNumber;
		const stage = stages[index];
		if (!stage) return;
		if (syncURL) {
			const url = new URL(location.href);
			if (index === stages.length - 1) url.searchParams.delete("year");
			else url.searchParams.set("year", String(stage.year));
			if (url.href !== location.href)
				history.replaceState(history.state, "", url);
		}
		target = stage.end;
		const paper = papers.find((p) => p.id === stage.id)!;
		endpoint.dataset.readPaper = stage.id;
		endpoint.href = `/publications/${stage.id}/`;
		endpoint.title = paper.title;
		endpoint.setAttribute("aria-label", `${stage.year}: ${paper.title}`);
		endpoint.textContent = `${stage.year} \u2197`;
		count.value = stage.count + (stage.count === 1 ? " work" : " works");
		control.setAttribute(
			"aria-valuetext",
			`Through ${stage.year}, ${count.value}`,
		);
		control.style.setProperty(
			"--progress",
			`${(index / (years.length - 1)) * 100}%`,
		);
		years.forEach((label, i) => {
			label.toggleAttribute("data-future", i > index);
			label.toggleAttribute("data-current", i === index);
		});
	}
	const requested = new URLSearchParams(location.search).get("year");
	const initial = stages.findIndex((stage) => String(stage.year) === requested);
	if (control && initial >= 0) control.valueAsNumber = initial;
	change();
	return {
		group,
		control,
		change,
		project(camera: Three.Camera, overview: boolean, box?: DOMRect) {
			endpoint.hidden = !overview || !box || target === 1;
			if (endpoint.hidden) return;
			screen.copy(traveler.position).project(camera);
			const x = ((screen.x + 1) * innerWidth) / 2;
			const y = ((1 - screen.y) * innerHeight) / 2;
			endpoint.hidden = y < 80 || y > innerHeight - 113;
			endpoint.style.left = `${x}px`;
			endpoint.style.top = `${y}px`;
		},
		through: () => stages[control?.valueAsNumber ?? -1]?.year ?? Infinity,
		update(time: number, visible: boolean, overview: boolean, blend: number) {
			group.visible = visible;
			backing.visible = weather.z > 0.01;
			material.uniforms.clock.value = time;
			const limit = overview ? target : 1;
			const current = material.uniforms.until;
			const settling = Math.abs(limit - current.value) > 0.0005;
			current.value =
				settling && exploring === overview
					? THREE.MathUtils.lerp(current.value, limit, blend)
					: limit;
			exploring = overview;
			const progress =
				settling || limit < 1 ? current.value : (time * 0.035) % 1;
			traveler.position.copy(curve.getPointAt(progress));
			traveler.position.y =
				displayHeight(traveler.position.x, traveler.position.z) + 0.11;
			return settling;
		},
	};
}
