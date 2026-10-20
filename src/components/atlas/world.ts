import {
	type FieldId,
	fieldForPaper,
	fields,
	isCobaltPhase,
	type Paper,
	type Phase,
	type SurfaceMode,
} from "./atlas-data";
import { fieldQuietWeights, terrainFieldWeights } from "./field-lighting";
import { layoutFieldTags } from "./field-tags";
import { createLeaderLayer } from "./leader-layer";
import { canExploreScene, needsAmbientFrames } from "./render-policy";
import { createResearchTrail } from "./research-trail";
import { beginScanPulse, type ScanPulse, sampleScanPulse } from "./scan-pulse";
import {
	beginSurfaceReveal,
	type SurfaceReveal,
	sampleSurfaceReveal,
} from "./surface-reveal";
import { terrainElevation } from "./terrain";
import { bakeTerrainLighting } from "./terrain-lighting";

export type WorldState = {
	phase: Phase;
	field: FieldId | null;
	reading: string | null;
	index: boolean;
	light: boolean;
	hovered: FieldId | null;
	previewPaper: string | null;
	lineageFocus: string | null;
	surface: SurfaceMode;
};
export type AtlasView = {
	phase: Phase;
	field: FieldId | null;
	index: boolean;
	eye: [number, number, number];
	look: [number, number, number];
	offset: [number, number];
	drag: number;
	viewport: [number, number];
};
export type AtlasWorld = {
	setState: (next: Partial<WorldState>) => void;
	captureView: () => AtlasView;
	restoreView: (view: AtlasView) => void;
	traceLineage: (
		from: string,
		to: string,
		progress: (value: number) => void,
	) => Promise<boolean>;
	cancelTrace: () => void;
	reset: () => void;
	pause: (value: boolean) => void;
	dispose: () => void;
};

const elevation = (x: number, z: number) => terrainElevation(x, z, fields);

export async function createAtlasWorld(
	root: HTMLElement,
	papers: Paper[],
): Promise<AtlasWorld | null> {
	const host = root.querySelector<HTMLElement>("[data-atlas-world]");
	if (!host) return null;
	const reduced = matchMedia("(prefers-reduced-motion: reduce)");
	const openingScan =
		document.documentElement.hasAttribute("data-atlas-intro") &&
		!reduced.matches;
	const THREE = await import("three");
	let renderer: InstanceType<typeof THREE.WebGLRenderer>;
	try {
		renderer = new THREE.WebGLRenderer({
			antialias: true,
			alpha: false,
			powerPreference: "low-power",
		});
	} catch {
		root.dataset.sceneReady = "fallback";
		return null;
	}
	renderer.setPixelRatio(
		Math.min(devicePixelRatio, innerWidth < 700 ? 1.35 : 1.65),
	);
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	host.append(renderer.domElement);
	renderer.domElement.setAttribute("aria-hidden", "true");
	const scene = new THREE.Scene();
	const background = new THREE.Color(0x1735d6);
	scene.background = background;
	scene.fog = new THREE.FogExp2(background, 0.032);
	const camera = new THREE.PerspectiveCamera(
		38,
		innerWidth / innerHeight,
		0.1,
		140,
	);
	const segments = innerWidth < 700 ? 180 : 280;
	const depthSegments = Math.round((segments * 28) / 34);
	const terrainGeometry = new THREE.PlaneGeometry(
		34,
		28,
		segments,
		depthSegments,
	);
	terrainGeometry.rotateX(-Math.PI / 2);
	const positions = terrainGeometry.getAttribute("position");
	const heights = new Float32Array(positions.count);
	const regionWeights = new Float32Array(positions.count * 3);
	for (let i = 0; i < positions.count; i++) {
		heights[i] = elevation(positions.getX(i), positions.getZ(i));
		positions.setY(i, heights[i]);
		regionWeights.set(
			terrainFieldWeights(positions.getX(i), positions.getZ(i), fields),
			i * 3,
		);
	}
	terrainGeometry.setAttribute(
		"fieldWeights",
		new THREE.Float32BufferAttribute(regionWeights, 3),
	);
	const fieldQuiet = new THREE.Vector3();
	const targetFieldQuiet = new THREE.Vector3();
	terrainGeometry.setAttribute(
		"terrainLight",
		new THREE.Float32BufferAttribute(
			bakeTerrainLighting(heights, segments + 1, depthSegments + 1, 34, 28),
			2,
		),
	);
	terrainGeometry.computeVertexNormals();
	const ridge = new Float32Array(positions.count);
	const stride = segments + 1;
	const stepX = 34 / segments;
	const stepZ = 28 / depthSegments;
	for (let z = 1; z < depthSegments; z++) {
		for (let x = 1; x < segments; x++) {
			const i = z * stride + x;
			const curvature =
				(2 * heights[i] - heights[i - 1] - heights[i + 1]) / (stepX * stepX) +
				(2 * heights[i] - heights[i - stride] - heights[i + stride]) /
					(stepZ * stepZ);
			ridge[i] = Math.max(0, Math.min(1, curvature * 0.25));
		}
	}
	terrainGeometry.setAttribute(
		"terrainRidge",
		new THREE.Float32BufferAttribute(ridge, 1),
	);
	const terrainMaterial = new THREE.ShaderMaterial({
		transparent: true,
		depthWrite: true,
		uniforms: {
			base: { value: new THREE.Color(0x345bed) },
			valley: { value: new THREE.Color(0x112987) },
			summit: { value: new THREE.Color(0xc0e2f0) },
			fogColor: { value: background },
			strength: { value: 1 },
			clock: { value: 0 },
			focus: { value: new THREE.Vector2(0, 0) },
			focusStrength: { value: 0 },
			fieldQuiet: { value: fieldQuiet },
			contourMode: { value: 0 },
			surfacePointer: { value: new THREE.Vector2(0, 0) },
			scanCenter: { value: new THREE.Vector2(0, 0) },
			scanRadius: { value: 0 },
			scanConceal: { value: openingScan ? 1 : 0 },
			scanEdge: { value: 0 },
		},
		vertexShader: `
			attribute vec3 fieldWeights; varying vec3 regionWeights;
			attribute vec2 terrainLight; varying vec2 bakedLight;
			attribute float terrainRidge; varying float ridgeWeight;
			varying vec3 terrainNormal; varying vec3 terrainPosition;
			varying float distanceToCamera;
			void main() {
				regionWeights = fieldWeights;
				bakedLight = terrainLight;
				ridgeWeight = terrainRidge;
				terrainNormal = normalize(mat3(modelMatrix) * normal);
				terrainPosition = (modelMatrix * vec4(position, 1.0)).xyz;
				vec4 v = modelViewMatrix * vec4(position, 1.0);
				distanceToCamera = -v.z;
				gl_Position = projectionMatrix * v;
			}`,
		fragmentShader: `
			varying vec3 regionWeights; uniform vec3 fieldQuiet;
			varying vec2 bakedLight;
			varying float ridgeWeight;
			uniform vec3 base; uniform vec3 valley; uniform vec3 summit;
			uniform vec3 fogColor; uniform float strength; uniform float clock;
			uniform vec2 focus; uniform float focusStrength;
			uniform float contourMode; uniform vec2 surfacePointer;
			uniform vec2 scanCenter; uniform float scanRadius; uniform float scanConceal; uniform float scanEdge;
			varying vec3 terrainNormal; varying vec3 terrainPosition;
			varying float distanceToCamera;
			float contour(float height, float interval) {
				float level = height / interval;
				float distance = abs(fract(level + 0.5) - 0.5);
				float width = max(fwidth(level), 0.001);
				return (1.0 - smoothstep(0.2, 1.0, distance / width)) * min(1.0, 0.13 / width);
			}
			void main() {
				float quiet = smoothstep(0.08, 0.92, dot(regionWeights, fieldQuiet));
				float lineClarity = mix(1.0, 0.36, quiet);
				vec3 n = normalize(terrainNormal);
				vec3 viewDirection = normalize(cameraPosition - terrainPosition);
				vec3 lightDirection = normalize(vec3(-0.65 + sin(clock * 0.12) * 0.18 + surfacePointer.x, 0.9, 0.6 + surfacePointer.y));
				float diffuse = max(0.0, dot(n, lightDirection));
				float halfLight = max(0.0, dot(n, normalize(lightDirection + viewDirection)));
				float satin = pow(halfLight, 26.0) * 0.085 + pow(halfLight, 100.0) * 0.34;
				float altitude = smoothstep(0.1, 5.2, terrainPosition.y);
				vec3 mineral = mix(valley, base, smoothstep(0.0, 1.8, terrainPosition.y));
				mineral = mix(mineral, summit, altitude * altitude * altitude * 0.38);
				vec3 color = mineral * (0.3 * bakedLight.x + diffuse * 0.92 * bakedLight.y);
				color *= mix(0.8, 1.0, bakedLight.x);
				color += summit * satin * (0.4 + 0.6 * bakedLight.y);
				float rim = pow(1.0 - max(0.0, dot(n, viewDirection)), 3.0);
				color += summit * rim * 0.043 * smoothstep(0.2, 2.0, terrainPosition.y);
				float edgeLight = pow(max(0.0, dot(n, normalize(vec3(0.8,0.45,-0.6)))),2.0) * rim;
				color += summit * edgeLight * 0.09;
				float nearDetail = 1.0 - smoothstep(25.0, 52.0, distanceToCamera);
				float lines = max(contour(terrainPosition.y, 0.14) * mix(0.025, 0.065, nearDetail), contour(terrainPosition.y, 0.7) * mix(0.12, 0.22, nearDetail));
				color = mix(color, summit, lines * lineClarity * smoothstep(0.15, 0.5, terrainPosition.y));
				float localFocus = exp(-dot(terrainPosition.xz - focus, terrainPosition.xz - focus) / 16.0);
				color += summit * localFocus * focusStrength * 0.085;
				float grazing = pow(max(0.0, dot(n, normalize(vec3(0.45, 0.65, -0.55)))), 3.0);
				vec3 porcelain = mix(vec3(0.10, 0.20, 0.62), vec3(0.67, 0.83, 0.97), smoothstep(0.6, 5.8, terrainPosition.y) * 0.82);
				vec3 studio = porcelain * (0.42 + 0.62 * diffuse) * mix(0.55, 1.0, bakedLight.x);
				studio += summit * (grazing * 0.18 + pow(halfLight, 70.0) * 0.30) * bakedLight.y;
				float engraving = max(contour(terrainPosition.y, 0.14) * 0.095, contour(terrainPosition.y, 0.7) * 0.38);
				studio = mix(studio, summit, engraving * lineClarity);
				color = mix(color, studio, 0.85);
				vec3 tangent = normalize(vec3(n.z, 0.0, -n.x) + vec3(0.0001, 0.0, 0.0));
				vec3 bitangent = normalize(cross(n, tangent));
				vec3 halfDirection = normalize(lightDirection + viewDirection);
				float ht = dot(halfDirection, tangent);
				float hb = dot(halfDirection, bitangent);
				float hn = max(0.02, dot(halfDirection, n));
				float brushed = exp(-(ht * ht / 0.23 + hb * hb / 0.012) / (hn * hn));
				vec3 silver = mix(vec3(0.56, 0.86, 1.0), vec3(0.94, 0.97, 1.0), 0.5 + 0.5 * dot(viewDirection, tangent));
				float facet = 0.22 + 0.78 * ridgeWeight;
				vec3 finished = color * vec3(0.87, 0.91, 0.97);
				finished += silver * brushed * facet * 0.55 * bakedLight.y * smoothstep(0.1, 0.7, terrainPosition.y);
				color = finished;
				vec3 technical = vec3(0.075, 0.14, 0.42) * (0.7 + 0.3 * diffuse);
				float ink = max(contour(terrainPosition.y, 0.14) * 0.44, contour(terrainPosition.y, 0.7) * 0.82);
				technical = mix(technical, vec3(0.66, 0.84, 0.99), ink * lineClarity);
				float h = smoothstep(0.0, 6.0, terrainPosition.y);
				float front = mix(-0.16, 1.16, contourMode);
				float developed = 1.0 - smoothstep(front - 0.12, front + 0.12, h);
				float traveling = 4.0 * contourMode * (1.0 - contourMode);
				float edge = exp(-pow((h - front) / 0.045, 2.0)) * traveling;
				color = mix(color, technical, developed);
				color += summit * edge * 0.075;
				float scanDistance = length(terrainPosition.xz - scanCenter);
				color = mix(color, technical, scanConceal * smoothstep(scanRadius - 0.9, scanRadius + 0.1, scanDistance));
				float scanFront = scanEdge * exp(-pow((scanDistance - scanRadius) / 0.32, 2.0));
				color = mix(color, vec3(0.97, 1.0, 0.62), scanFront * 0.6);
				color = mix(color, mix(fogColor, color * 0.86, 0.72), quiet);
				float fog = exp(-max(0.0, distanceToCamera - 22.0) * 0.02);
				color = mix(fogColor, color, fog);
				float alpha = smoothstep(0.0, 0.5, terrainPosition.y) * strength;
				gl_FragColor = vec4(color, alpha);
				#include <colorspace_fragment>
			}`,
	});
	const terrain = new THREE.Mesh(terrainGeometry, terrainMaterial);
	scene.add(terrain);

	const grid = new THREE.GridHelper(52, 26, 0x7896ff, 0x7896ff);
	grid.position.y = -0.1;
	const gridMaterial = grid.material as InstanceType<
		typeof THREE.LineBasicMaterial
	>;
	gridMaterial.transparent = true;
	gridMaterial.opacity = 0.085;
	scene.add(grid);
	const scanRingMaterial = new THREE.MeshBasicMaterial({
		color: 0xf5ff65,
		transparent: true,
		opacity: 0,
		fog: false,
		depthWrite: false,
		side: THREE.DoubleSide,
	});
	const scanRing = new THREE.Mesh(
		new THREE.RingGeometry(0.992, 1, 192),
		scanRingMaterial,
	);
	scanRing.rotation.x = -Math.PI / 2;
	scanRing.position.y = 0.02;
	scanRing.visible = false;
	scene.add(scanRing);
	let scan: ScanPulse | null = null;
	let openingScanPending = openingScan;
	const markerMaterial = new THREE.MeshBasicMaterial({
		color: 0xf5ff65,
		fog: false,
	});
	const inactiveMaterial = new THREE.MeshBasicMaterial({
		color: 0xdae3ff,
		fog: false,
	});
	const origin = new THREE.Vector3(0, elevation(0, 7) + 0.06, 7);
	const selected = papers.filter((paper) => paper.selected);
	const paperPositions = new Map<string, InstanceType<typeof THREE.Vector3>>();
	const paperMarkers = new Map<string, InstanceType<typeof THREE.Mesh>>();
	for (const field of fields) {
		const items = selected.filter((p) => fieldForPaper(p) === field.id);
		items.forEach((paper, index) => {
			const angle = 0.5 + index * 1.65;
			const radius = 1.5 + (index % 2) * 0.8;
			const x = field.x + Math.cos(angle) * radius,
				z = field.z + Math.sin(angle) * radius;
			const point = new THREE.Vector3(x, elevation(x, z) + 0.09, z);
			paperPositions.set(paper.id, point);
			const mark = new THREE.Mesh(
				new THREE.SphereGeometry(0.05, 12, 8),
				inactiveMaterial,
			);
			mark.position.copy(point);
			scene.add(mark);
			paperMarkers.set(paper.id, mark);
		});
	}
	const trail = createResearchTrail(
		THREE,
		selected,
		paperPositions,
		elevation,
		fieldQuiet,
		root.querySelector<HTMLElement>("[data-atlas-annotations]")!,
	);
	if (trail) scene.add(trail.group);
	// Unselected papers are revealed only while reading; unclassified work stays near the origin.
	for (const [index, paper] of papers.filter((p) => !p.selected).entries()) {
		const field = fields.find((f) => f.id === fieldForPaper(paper));
		const angle = 0.7 + index * 1.7;
		const x = (field?.x ?? 0) + Math.cos(angle) * (field ? 2.6 : 1.8);
		const z = (field?.z ?? 7.5) + Math.sin(angle) * (field ? 2.4 : 0.8);
		const point = new THREE.Vector3(x, elevation(x, z) + 0.09, z);
		paperPositions.set(paper.id, point);
		const marker = new THREE.Mesh(
			new THREE.SphereGeometry(0.05, 12, 8),
			inactiveMaterial,
		);
		marker.position.copy(point);
		marker.visible = false;
		scene.add(marker);
		paperMarkers.set(paper.id, marker);
	}
	const lineageGroup = new THREE.Group();
	const lineages: {
		from: string;
		to: string;
		curve: InstanceType<typeof THREE.QuadraticBezierCurve3>;
		mesh: InstanceType<typeof THREE.Mesh>;
		material: InstanceType<typeof THREE.MeshBasicMaterial>;
		traveler: InstanceType<typeof THREE.Mesh>;
	}[] = [];
	for (const paper of papers) {
		const start = paperPositions.get(paper.lineage?.sourceId ?? ""),
			end = paperPositions.get(paper.id);
		if (!start || !end) continue;
		const middle = start.clone().lerp(end, 0.5);
		middle.y += 2.8;
		const curve = new THREE.QuadraticBezierCurve3(start, middle, end);
		const material = new THREE.MeshBasicMaterial({
			color: 0xf5ff65,
			transparent: true,
			opacity: 0.7,
			fog: false,
		});
		const mesh = new THREE.Mesh(
			new THREE.TubeGeometry(curve, 80, 0.023, 5, false),
			material,
		);
		const traveler = new THREE.Mesh(
			new THREE.SphereGeometry(0.09, 16, 12),
			markerMaterial,
		);
		traveler.visible = false;
		lineageGroup.add(mesh, traveler);
		lineages.push({
			from: paper.lineage!.sourceId,
			to: paper.id,
			curve,
			mesh,
			material,
			traveler,
		});
	}
	lineageGroup.visible = false;
	scene.add(lineageGroup);
	const fieldLabels = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-field-pin]"),
	);
	const paperLabels = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-paper-pin]"),
	);
	const paperPreview = root.querySelector<HTMLElement>("[data-paper-preview]")!;
	const readingLabel = root.querySelector<HTMLElement>(
		"[data-reading-map-label]",
	)!;
	const leaderLayer = createLeaderLayer(
		root.querySelector("[data-atlas-annotations]")!,
	);
	const fieldLeaders = new Map(
		fields.map((field) => [field.id as string, leaderLayer.leader("field")]),
	);
	const previewLeader = leaderLayer.leader("preview", false);
	const catalogLeader = leaderLayer.leader("link");
	const readingLeader = leaderLayer.leader("reading");
	const surveyYearLeaders = new Map(
		selected.map((paper) => [paper.id, leaderLayer.leader("preview", false)]),
	);
	const state: WorldState = {
		phase: "overview",
		field: null,
		reading: null,
		index: false,
		light: false,
		hovered: null,
		previewPaper: null,
		lineageFocus: null,
		surface: "relief",
	};
	let surfaceReveal: SurfaceReveal | null = null;
	function settleSurface() {
		surfaceReveal = null;
		terrainMaterial.uniforms.contourMode.value =
			state.surface === "contours" ? 1 : 0;
	}
	function changeSurface(now: number) {
		const target = state.surface === "contours" ? 1 : 0;
		const current = surfaceReveal
			? sampleSurfaceReveal(surfaceReveal, now).value
			: terrainMaterial.uniforms.contourMode.value;
		if (
			!hasRendered ||
			paused ||
			reduced.matches ||
			document.hidden ||
			!canExploreScene(state)
		) {
			settleSurface();
		} else {
			terrainMaterial.uniforms.contourMode.value = current;
			surfaceReveal = beginSurfaceReveal(current, target, now);
		}
	}
	let paused = reduced.matches,
		raf = 0,
		last = 0,
		time = 0,
		disposed = false;
	let contextLost = false;
	let drag = 0,
		targetDrag = 0,
		dragStart = 0,
		downX = 0,
		dragging = false;
	let capturedPointer: number | null = null;
	const pointer = { x: 0, y: 0 };
	const easedPointer = { x: 0, y: 0 };
	const eye = new THREE.Vector3(19, 17, 24),
		look = new THREE.Vector3(0, 0, 0);
	const targetEye = eye.clone(),
		targetLook = look.clone();
	let offsetX = -0.19,
		offsetY = 0,
		targetOffsetX = offsetX,
		targetOffsetY = 0;
	const targetColor = new THREE.Color(0x1735d6);
	type Pose = {
		eye: InstanceType<typeof THREE.Vector3>;
		look: InstanceType<typeof THREE.Vector3>;
		offsetX: number;
		offsetY: number;
	};
	let surveyMove: { start: Pose; started: number } | null = null;
	const planView = () => state.phase === "research" && !state.reading;
	const sceneVisible = () => isCobaltPhase(state.phase);
	const readerDirection = new THREE.Vector3(8, 7.5, 14).normalize();
	let flight: {
		edge: (typeof lineages)[number];
		started: number;
		duration: number;
		reverse: boolean;
		start: Pose;
		end: Pose;
		progress: (value: number) => void;
		resolve: (value: boolean) => void;
	} | null = null;
	const listeners: (() => void)[] = [];
	function listen(
		target: EventTarget,
		type: string,
		handler: EventListener,
		options?: AddEventListenerOptions,
	) {
		target.addEventListener(type, handler, options);
		listeners.push(() => target.removeEventListener(type, handler, options));
	}
	const sceneFrames = {
		overview: root.querySelector<HTMLElement>('[data-scene-frame="overview"]'),
		research: root.querySelector<HTMLElement>('[data-scene-frame="research"]'),
	};
	function sceneBox() {
		if (state.phase !== "overview" && state.phase !== "research") return;
		const box = sceneFrames[state.phase]?.getBoundingClientRect();
		return box && box.width > 0 && box.height > 0 ? box : undefined;
	}
	let sceneCenterY = innerHeight * 0.5;
	function composeCamera(pose: Pose, readingId = state.reading) {
		if (state.phase !== "overview" && state.phase !== "research") return;
		const box = sceneBox();
		if (!box || !sceneVisible()) return;
		const mobile = innerWidth <= 860;
		const reader = document.querySelector<HTMLElement>("[data-atlas-reader]");
		const readingWidth =
			innerWidth - (reader?.offsetWidth ?? Math.min(760, innerWidth * 0.57));
		const width = readingId ? readingWidth * 0.92 : box.width;
		const height = readingId
			? innerHeight * 0.75
			: Math.min(
					box.height,
					innerHeight * (planView() && !mobile ? 0.64 : 0.79),
				);
		const centerX = readingId ? readingWidth / 2 : box.left + box.width / 2;
		sceneCenterY =
			mobile && !readingId ? box.top + box.height / 2 : innerHeight * 0.49;
		pose.offsetX = 0.5 - centerX / innerWidth;
		pose.offsetY = 0.5 - sceneCenterY / innerHeight;
		const direction = pose.eye.clone().sub(pose.look).normalize();
		const right = new THREE.Vector3()
			.crossVectors(new THREE.Vector3(0, 1, 0), direction)
			.normalize();
		const up = new THREE.Vector3().crossVectors(direction, right).normalize();
		const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
		const tanX = ((tan * Math.max(200, width)) / innerHeight) * 0.9;
		const tanY = ((tan * Math.max(180, height)) / innerHeight) * 0.84;
		const activePaper = papers.find((p) => p.id === readingId);
		const paperPoint = readingId ? paperPositions.get(readingId) : null;
		const focused = fields.find(
			(f) => f.id === (activePaper ? fieldForPaper(activePaper) : state.field),
		);
		const subjects = paperPoint
			? [{ x: paperPoint.x, z: paperPoint.z }]
			: focused && state.phase === "research" && !state.index && !planView()
				? [focused]
				: fields;
		let distance = 0;
		const includePoint = (point: InstanceType<typeof THREE.Vector3>) => {
			const relative = point.sub(pose.look);
			const near = relative.dot(direction);
			distance = Math.max(
				distance,
				near + Math.abs(relative.dot(right)) / tanX,
				near + Math.abs(relative.dot(up)) / tanY,
			);
		};
		for (const subject of subjects) {
			includePoint(
				new THREE.Vector3(
					subject.x,
					elevation(subject.x, subject.z) + 1.5,
					subject.z,
				),
			);
			for (let i = 0; i < 8; i++) {
				const angle = (i * Math.PI) / 4;
				const x = subject.x + Math.cos(angle) * (paperPoint ? 3.0 : 3.5);
				const z = subject.z + Math.sin(angle) * (paperPoint ? 3.2 : 3.7);
				includePoint(new THREE.Vector3(x, elevation(x, z), z));
			}
		}
		if (paperPoint && focused)
			includePoint(
				new THREE.Vector3(
					focused.x,
					elevation(focused.x, focused.z) + 0.8,
					focused.z,
				),
			);
		if ((!focused || planView()) && !paperPoint) includePoint(origin.clone());
		pose.eye.copy(pose.look).addScaledVector(direction, Math.max(15, distance));
	}
	function cameraPose(readingId = state.reading): Pose {
		const pose = { eye: eye.clone(), look: look.clone(), offsetX, offsetY };
		const targetEye = pose.eye,
			targetLook = pose.look;
		let targetOffsetX = pose.offsetX,
			targetOffsetY = pose.offsetY;
		const field = fields.find((f) => f.id === state.field);
		const mobile = innerWidth <= 860;
		if (state.phase === "overview") {
			targetEye.set(14, 13, 24);
			targetLook.set(0, 1.2, 0.4);
			targetOffsetX = -0.21;
			targetOffsetY = 0.02;
		} else if (planView()) {
			targetLook.set(0, 1.2, -1);
			targetEye.set(0, 32, 3);
			targetOffsetX = -0.2;
			targetOffsetY = 0;
		} else if (state.phase === "research" && field && !state.index) {
			targetLook.set(field.x, elevation(field.x, field.z) * 0.6, field.z);
			targetEye.set(field.x + 8, 9, field.z + 14);
			targetOffsetX = -0.2;
			targetOffsetY = 0;
		} else if (state.phase === "research") {
			targetEye.set(12, 16, 24);
			targetLook.set(0, 1.3, -0.7);
			targetOffsetX = -0.2;
			targetOffsetY = 0.03;
		} else if (state.phase === "journey") {
			targetEye.set(7, 27, 16);
			targetLook.set(0, 0, 2);
			targetOffsetX = -0.2;
			targetOffsetY = 0;
		} else if (state.phase === "awards") {
			targetEye.set(-13, 24, 17);
			targetLook.set(0, 0, 0);
			targetOffsetX = -0.12;
			targetOffsetY = 0;
		} else {
			targetEye.set(0, 30, 15);
			targetLook.set(0, 0, 0);
			targetOffsetX = -0.25;
			targetOffsetY = 0;
		}
		if (mobile) {
			targetOffsetX = 0;
			targetOffsetY = state.phase === "overview" ? -0.17 : 0.02;
			targetEye.y += 4;
		}
		const point = readingId ? paperPositions.get(readingId) : null;
		if (point) {
			targetLook.copy(point);
			targetLook.y += 0.18;
			targetEye.copy(targetLook).addScaledVector(readerDirection, 20);
		}
		pose.offsetX = targetOffsetX;
		pose.offsetY = targetOffsetY;
		composeCamera(pose, readingId);
		return pose;
	}
	function adoptPose(pose: Pose) {
		targetEye.copy(pose.eye);
		targetLook.copy(pose.look);
		targetOffsetX = pose.offsetX;
		targetOffsetY = pose.offsetY;
	}
	function goals() {
		adoptPose(cameraPose());
		appearance();
	}
	// Crossing between cobalt and the reading surface swaps colour in one frame so
	// the chapter cut overlay can wipe the outgoing surface away cleanly.
	let cobaltShown = true;
	let snapBackground = false;
	function appearance() {
		const blue = isCobaltPhase(state.phase);
		if (blue !== cobaltShown) {
			cobaltShown = blue;
			snapBackground = true;
		}
		targetColor.set(blue ? 0x1735d6 : state.light ? 0xf1ece2 : 0x111116);
		const highlighted = fields.find(
			(f) => f.id === (state.hovered ?? state.field),
		);
		if (highlighted)
			terrainMaterial.uniforms.focus.value.set(highlighted.x, highlighted.z);
		const related =
			flight?.edge ?? lineages.find((edge) => edge.to === state.lineageFocus);
		const activeField =
			state.reading || (state.phase === "research" && !state.index)
				? state.field
				: null;
		const retainedFields = related
			? [related.from, related.to].flatMap((id) => {
					const paper = papers.find((paper) => paper.id === id);
					const field = paper && fieldForPaper(paper);
					return field ? [field] : [];
				})
			: [];
		targetFieldQuiet.fromArray(
			fieldQuietWeights(fields, activeField, retainedFields),
		);
		for (const edge of lineages) {
			const target = papers.find((p) => p.id === edge.to)!;
			edge.mesh.visible =
				(!state.index || !!state.reading) &&
				(edge === related ||
					state.reading === edge.to ||
					state.reading === edge.from ||
					(!state.reading &&
						state.phase === "research" &&
						fieldForPaper(target) === state.field));
			edge.material.opacity = edge === related ? 1 : state.reading ? 0.4 : 0.7;
		}
		lineageGroup.visible = lineages.some((edge) => edge.mesh.visible);
		for (const [id, mesh] of paperMarkers) {
			const paper = papers.find((p) => p.id === id)!;
			const connected = related && (id === related.from || id === related.to);
			mesh.material =
				state.reading === id || state.previewPaper === id || connected
					? markerMaterial
					: inactiveMaterial;
			mesh.visible =
				!!connected ||
				state.reading === id ||
				(!!paper.selected && state.phase === "research" && !state.index);
		}
		const readingPaper = papers.find((p) => p.id === state.reading);
		if (readingPaper) {
			readingLabel.querySelector<HTMLElement>(
				"[data-reading-map-meta]",
			)!.textContent =
				`${readingPaper.year} / ${readingPaper.venueShort ?? "Research"}`;
			readingLabel.querySelector<HTMLElement>(
				"[data-reading-map-title]",
			)!.textContent = readingPaper.title;
		}
		invalidate();
	}
	function cancelTrace() {
		const active = flight;
		if (!active) return;
		flight = null;
		active.edge.traveler.visible = false;
		active.resolve(false);
		delete root.dataset.lineageFlight;
		goals();
	}
	function projectLabels() {
		let previewVisible = false;
		const plan = planView();
		const box = sceneBox();
		const active =
			(state.phase === "overview" || state.phase === "research") &&
			!state.reading &&
			!state.index &&
			(innerWidth > 860 || plan);
		trail?.project(
			camera,
			!state.reading && !state.index && !plan && sceneVisible(),
			box,
		);
		const summits = fieldLabels.map((label, slot) => {
			const field = fields.find((f) => f.id === label.dataset.fieldPin)!;
			const point = new THREE.Vector3(
				field.x,
				elevation(field.x, field.z) + 0.1,
				field.z,
			).project(camera);
			const x = (point.x * 0.5 + 0.5) * innerWidth;
			const y = (-point.y * 0.5 + 0.5) * innerHeight;
			label.hidden =
				!active ||
				(!!state.field && !plan) ||
				point.z > 1 ||
				(plan
					? !box || box.bottom < 100 || box.top > innerHeight - 80
					: x < innerWidth * 0.46 ||
						x > innerWidth - 40 ||
						y < 150 ||
						y > innerHeight - 80);
			if (label.hidden) fieldLeaders.get(field.id)!.hide();
			return { label, field, slot, x, y };
		});
		const shownSummits = summits.filter((summit) => !summit.label.hidden);
		const tags = layoutFieldTags(shownSummits, innerWidth, fields.length);
		shownSummits.forEach(({ label, field, x, y }, index) => {
			const slot = fields.findIndex((item) => item.id === field.id);
			if (plan && box) {
				const compact = innerWidth <= 860;
				const inset = innerWidth <= 860 ? 0 : 28;
				const gap = compact ? 8 : 16;
				const width = (box.width - inset * 2 - gap * 2) / 3;
				const left = box.left + inset + slot * (width + gap);
				// Fixed furniture stays below the caption throughout the camera move.
				const top = box.top + (innerWidth <= 860 ? 8 : 64);
				label.style.width = `${width}px`;
				label.style.left = `${left}px`;
				label.style.top = `${top}px`;
				const band = top + label.offsetHeight + 5;
				const center = left + width / 2;
				fieldLeaders
					.get(field.id)!
					.show(`M${center} ${band}L${x} ${y - 6}`, { x, y });
				return;
			}
			const tag = tags[index];
			label.style.width = `${tag.width}px`;
			label.style.left = `${tag.left}px`;
			label.style.top = `${tag.band - label.offsetHeight}px`;
			fieldLeaders.get(field.id)!.show(tag.leader, { x, y });
		});
		const surveyYears: { x: number; y: number }[] = [];
		for (const label of paperLabels) {
			const paper = selected.find((p) => p.id === label.dataset.paperPin)!;
			const point = paperPositions.get(paper.id)!.clone().project(camera);
			const x = (point.x * 0.5 + 0.5) * innerWidth,
				y = (-point.y * 0.5 + 0.5) * innerHeight;
			label.hidden =
				!active ||
				state.phase !== "research" ||
				(!plan && !state.field) ||
				(!plan && fieldForPaper(paper) !== state.field) ||
				x < (plan && innerWidth <= 860 ? 20 : innerWidth * 0.44) ||
				x > innerWidth - (plan && innerWidth <= 860 ? 20 : 40) ||
				y < 100 ||
				y > innerHeight - 75 ||
				point.z > 1;
			label.style.left = `${x}px`;
			label.style.top = `${y}px`;
			const yearLeader = surveyYearLeaders.get(paper.id);
			yearLeader?.hide();
			if (plan && !label.hidden) {
				const candidates = [0, 20, 40, 60].flatMap((offset) => [
					{ x: x + 7, y: y + 8 + offset },
					{ x: x + 7, y: y - 24 - offset },
					{ x: x - 41, y: y + 8 + offset },
					{ x: x - 41, y: y - 24 - offset },
				]);
				const position =
					candidates.find(
						(candidate) =>
							candidate.x > 16 &&
							candidate.x < innerWidth - 48 &&
							candidate.y > 80 &&
							candidate.y < innerHeight - 95 &&
							!surveyYears.some(
								(other) =>
									Math.abs(candidate.x - other.x) < 42 &&
									Math.abs(candidate.y - other.y) < 20,
							),
					) ?? candidates[1];
				surveyYears.push(position);
				label.style.setProperty("--survey-label-x", `${position.x - x + 21}px`);
				label.style.setProperty("--survey-label-y", `${position.y - y + 21}px`);
				const endX = Math.max(position.x, Math.min(position.x + 34, x));
				const endY = Math.max(position.y, Math.min(position.y + 16, y));
				if (Math.hypot(endX - x, endY - y) > 18)
					yearLeader?.show(`M${x} ${y}L${endX} ${endY}`);
			}
			if (!label.hidden && state.previewPaper === paper.id) {
				previewVisible = true;
				paperPreview.hidden = false;
				const width = paperPreview.offsetWidth,
					height = paperPreview.offsetHeight;
				let left = x + 26;
				if (left + width > innerWidth - 40) left = x - width - 26;
				left = Math.max(
					innerWidth * 0.43,
					Math.min(innerWidth - width - 32, left),
				);
				const top = Math.max(
					80,
					Math.min(innerHeight - height - 80, y - height / 2),
				);
				paperPreview.style.left = `${left}px`;
				paperPreview.style.top = `${top}px`;
				previewLeader.show(
					`M${x} ${y}L${left < x ? left + width : left} ${top + 14}`,
				);
			}
		}
		paperPreview.hidden = !previewVisible;
		if (!previewVisible) previewLeader.hide();
		linkCatalogPreview(active);
		readingLabel.hidden = true;
		readingLeader.hide();
		const activePoint = state.reading
			? paperPositions.get(state.reading)
			: null;
		const readerWidth =
			document.querySelector<HTMLElement>("[data-atlas-reader]")?.offsetWidth ??
			innerWidth;
		const available = innerWidth - readerWidth;
		if (
			activePoint &&
			available >= 300 &&
			!flight &&
			!root.hasAttribute("data-lineage-travel")
		) {
			const point = activePoint.clone().project(camera);
			const x = (point.x * 0.5 + 0.5) * innerWidth,
				y = (-point.y * 0.5 + 0.5) * innerHeight;
			if (
				point.z < 1 &&
				x > 24 &&
				x < available - 24 &&
				y > 80 &&
				y < innerHeight - 100
			) {
				readingLabel.hidden = false;
				const width = Math.min(250, available - 64);
				const left = Math.max(28, Math.min(available - width - 28, x + 44));
				const top = Math.max(
					90,
					Math.min(innerHeight - readingLabel.offsetHeight - 30, y + 56),
				);
				readingLabel.style.width = `${width}px`;
				readingLabel.style.left = `${left}px`;
				readingLabel.style.top = `${top}px`;
				readingLeader.show(`M${x} ${y}L${left + 36} ${top - 8}H${left}`, {
					x,
					y,
				});
			}
		}
	}
	function linkCatalogPreview(active: boolean) {
		const entry =
			active && state.phase === "research" && state.previewPaper
				? root.querySelector<HTMLElement>(".catalog-paper[data-previewed]")
				: null;
		const target =
			entry && state.previewPaper
				? paperPositions.get(state.previewPaper)!.clone().project(camera)
				: null;
		if (!entry || !target || target.z > 1) {
			catalogLeader.hide();
			return;
		}
		const rect = entry.getBoundingClientRect();
		const x = (target.x * 0.5 + 0.5) * innerWidth;
		const y = (-target.y * 0.5 + 0.5) * innerHeight;
		const startX = rect.right + 12;
		const startY = rect.top + 22;
		if (rect.bottom < 60 || rect.top > innerHeight || x < startX + 60) {
			catalogLeader.hide();
			return;
		}
		catalogLeader.show(`M${startX} ${startY}H${startX + 40}L${x} ${y}`, {
			x,
			y,
		});
	}
	let lastInspection = 0;
	let hasRendered = false;
	let nextFrameAt = 0;
	let renderCount = 0;
	const inspect = new URLSearchParams(location.search).has("inspect");
	function frame(now: number) {
		if (disposed || contextLost) return;
		raf = 0;
		if (!sceneVisible()) return;
		if (now < nextFrameAt) {
			raf = requestAnimationFrame(frame);
			return;
		}
		const dt = Math.max(0, Math.min((now - last) / 1000 || 1 / 60, 0.05));
		last = now;
		const ambientMotion = needsAmbientFrames(state, paused);
		if (surfaceReveal) {
			const sample = sampleSurfaceReveal(surfaceReveal, now);
			terrainMaterial.uniforms.contourMode.value = sample.value;
			if (sample.done) surfaceReveal = null;
		}
		if (ambientMotion) time += dt;
		if (
			innerWidth <= 860 &&
			!state.reading &&
			(state.phase === "overview" || state.phase === "research")
		) {
			const box = sceneBox();
			if (box) {
				sceneCenterY = box.top + box.height / 2;
				targetOffsetY = 0.5 - sceneCenterY / innerHeight;
			}
		}
		const blend =
			!hasRendered || reduced.matches || paused ? 1 : 1 - Math.exp(-dt * 4.2);
		const inputBlend =
			!hasRendered || reduced.matches ? 1 : 1 - Math.exp(-dt * 11);
		fieldQuiet.lerp(
			targetFieldQuiet,
			!hasRendered || paused || reduced.matches ? 1 : inputBlend,
		);
		const pointerX = ambientMotion && !planView() ? pointer.x : 0;
		const pointerY = ambientMotion && !planView() ? pointer.y : 0;
		drag = THREE.MathUtils.lerp(drag, targetDrag, inputBlend);
		easedPointer.x = THREE.MathUtils.lerp(easedPointer.x, pointerX, inputBlend);
		easedPointer.y = THREE.MathUtils.lerp(easedPointer.y, pointerY, inputBlend);
		eye.lerp(targetEye, blend);
		look.lerp(targetLook, blend);
		offsetX = THREE.MathUtils.lerp(offsetX, targetOffsetX, blend);
		offsetY = THREE.MathUtils.lerp(offsetY, targetOffsetY, blend);
		if (surveyMove) {
			const t =
				paused || reduced.matches
					? 1
					: Math.min(1, (now - surveyMove.started) / 1250);
			const eased = t * t * (3 - 2 * t);
			eye.copy(surveyMove.start.eye).lerp(targetEye, eased);
			look.copy(surveyMove.start.look).lerp(targetLook, eased);
			offsetX = THREE.MathUtils.lerp(
				surveyMove.start.offsetX,
				targetOffsetX,
				eased,
			);
			offsetY = THREE.MathUtils.lerp(
				surveyMove.start.offsetY,
				targetOffsetY,
				eased,
			);
			if (t === 1) surveyMove = null;
		}
		if (flight) {
			const active = flight;
			const t = Math.max(
				0,
				Math.min(1, (now - active.started) / active.duration),
			);
			const eased = t * t * (3 - 2 * t);
			const startPoint = active.edge.curve.getPointAt(active.reverse ? 1 : 0);
			const endPoint = active.edge.curve.getPointAt(active.reverse ? 0 : 1);
			const routePoint = active.edge.curve.getPointAt(
				active.reverse ? 1 - eased : eased,
			);
			look
				.copy(routePoint)
				.add(
					active.start.look
						.clone()
						.sub(startPoint)
						.lerp(active.end.look.clone().sub(endPoint), eased),
				);
			const distance = active.start.eye
				.clone()
				.sub(active.start.look)
				.lerp(active.end.eye.clone().sub(active.end.look), eased);
			distance.y += Math.sin(t * Math.PI) * 0.8;
			eye.copy(look).add(distance);
			offsetX = THREE.MathUtils.lerp(
				active.start.offsetX,
				active.end.offsetX,
				eased,
			);
			offsetY = THREE.MathUtils.lerp(
				active.start.offsetY,
				active.end.offsetY,
				eased,
			);
			active.edge.traveler.position.copy(routePoint);
			active.progress(eased);
			if (t === 1) {
				flight = null;
				active.edge.traveler.visible = false;
				adoptPose(active.end);
				delete root.dataset.lineageFlight;
				active.resolve(true);
			}
		}
		const relative = eye.clone().sub(look);
		relative.applyAxisAngle(
			new THREE.Vector3(0, 1, 0),
			drag + easedPointer.x * 0.035,
		);
		camera.position.copy(look).add(relative);
		camera.position.y += easedPointer.y * 0.2;
		camera.lookAt(look);
		camera.setViewOffset(
			innerWidth,
			innerHeight,
			innerWidth * offsetX,
			innerHeight * offsetY,
			innerWidth,
			innerHeight,
		);
		background.lerp(targetColor, snapBackground ? 1 : blend);
		snapBackground = false;
		scene.fog!.color.copy(background);
		if (scan) {
			const pulse = sampleScanPulse(scan, now);
			terrainMaterial.uniforms.scanRadius.value = pulse.radius;
			terrainMaterial.uniforms.scanEdge.value = pulse.edge;
			scanRing.visible = pulse.edge > 0 && !pulse.done;
			scanRing.scale.setScalar(Math.max(0.01, pulse.radius));
			scanRingMaterial.opacity = pulse.edge * 0.6;
			if (pulse.done) {
				scan = null;
				terrainMaterial.uniforms.scanConceal.value = 0;
				terrainMaterial.uniforms.scanEdge.value = 0;
				scanRing.visible = false;
			}
		}
		const blue = isCobaltPhase(state.phase);
		terrainMaterial.uniforms.strength.value = THREE.MathUtils.lerp(
			terrainMaterial.uniforms.strength.value,
			blue ? 1 : 0,
			blend,
		);
		terrainMaterial.uniforms.clock.value = time;
		terrainMaterial.uniforms.surfacePointer.value.set(
			easedPointer.x * 0.75,
			easedPointer.y * 0.7,
		);
		terrainMaterial.uniforms.focusStrength.value = THREE.MathUtils.lerp(
			terrainMaterial.uniforms.focusStrength.value,
			state.hovered || state.field ? 1 : 0,
			blend,
		);
		gridMaterial.opacity = blue ? 0.085 : 0;
		markerMaterial.visible = blue;
		trail?.update(time, blue && !state.index);
		let markersSettling = false;
		for (const [id, marker] of paperMarkers) {
			const edge =
				flight?.edge ?? lineages.find((e) => e.to === state.lineageFocus);
			const size =
				state.reading === id
					? 2.2
					: state.previewPaper === id ||
							(edge && (edge.from === id || edge.to === id))
						? 1.9
						: 1;
			marker.scale.setScalar(
				THREE.MathUtils.lerp(marker.scale.x, size, inputBlend),
			);
			markersSettling ||= Math.abs(marker.scale.x - size) > 0.003;
		}
		renderer.render(scene, camera);
		renderCount++;
		if (inspect) {
			root.dataset.fieldLighting = JSON.stringify(
				fieldQuiet.toArray().map((value) => Math.round(value * 1000) / 1000),
			);
			root.dataset.surfaceBlend = String(
				terrainMaterial.uniforms.contourMode.value,
			);
			root.dataset.surfaceAnimating = String(!!surfaceReveal);
			root.dataset.surveyMoving = String(!!surveyMove);
			root.dataset.renderCount = String(renderCount);
			root.dataset.cameraLook = JSON.stringify(
				look.toArray().map((n) => Math.round(n * 100) / 100),
			);
			root.dataset.cameraDrag = String(Math.round(drag * 1000) / 1000);
			root.dataset.camera = JSON.stringify(
				camera.position.toArray().map((n) => Math.round(n * 100) / 100),
			);
		}
		hasRendered = true;
		if (openingScanPending) {
			openingScanPending = false;
			startScan(origin.x, origin.z, {
				radius: 27,
				duration: 1900,
				conceals: true,
				delay: 650,
			});
		}
		projectLabels();
		if (lastInspection === 0 || now - lastInspection > 900) {
			lastInspection = now;
			root.dataset.camera = JSON.stringify(
				camera.position.toArray().map((n) => Math.round(n * 100) / 100),
			);
			if (inspect) {
				root.dataset.cameraLook = JSON.stringify(
					look.toArray().map((n) => Math.round(n * 100) / 100),
				);
				root.dataset.cameraDrag = String(Math.round(drag * 1000) / 1000);
				const gl = renderer.getContext(),
					pixels = new Uint8Array(
						gl.drawingBufferWidth * gl.drawingBufferHeight * 4,
					);
				gl.readPixels(
					0,
					0,
					gl.drawingBufferWidth,
					gl.drawingBufferHeight,
					gl.RGBA,
					gl.UNSIGNED_BYTE,
					pixels,
				);
				const colors = new Set<number>();
				let hash = 0,
					yellow = 0;
				for (let i = 0; i < pixels.length; i += 64) {
					colors.add((pixels[i] << 16) + (pixels[i + 1] << 8) + pixels[i + 2]);
					hash =
						(Math.imul(hash, 31) +
							pixels[i] +
							pixels[i + 1] * 3 +
							pixels[i + 2] * 7) >>>
						0;
					if (pixels[i] > 130 && pixels[i + 1] > 140 && pixels[i + 2] < 160)
						yellow++;
				}
				root.dataset.pixelCheck = JSON.stringify({
					colors: colors.size,
					hash,
					yellow,
				});
			}
		}
		if (root.dataset.sceneReady !== "true") root.dataset.sceneReady = "true";
		const settling =
			fieldQuiet.distanceToSquared(targetFieldQuiet) > 0.000004 ||
			markersSettling ||
			Math.abs(drag - targetDrag) > 0.0001 ||
			Math.abs(easedPointer.x - pointerX) > 0.0001 ||
			Math.abs(easedPointer.y - pointerY) > 0.0001 ||
			Math.abs(
				terrainMaterial.uniforms.focusStrength.value -
					(state.hovered || state.field ? 1 : 0),
			) > 0.003 ||
			eye.distanceToSquared(targetEye) > 0.0001 ||
			look.distanceToSquared(targetLook) > 0.0001 ||
			Math.abs(offsetX - targetOffsetX) > 0.0001 ||
			Math.abs(offsetY - targetOffsetY) > 0.0001 ||
			Math.abs(background.r - targetColor.r) +
				Math.abs(background.g - targetColor.g) +
				Math.abs(background.b - targetColor.b) >
				0.001;
		root.dataset.sceneActivity = flight
			? "travel"
			: surveyMove
				? "survey"
				: surfaceReveal
					? "surface"
					: scan
						? "scan"
						: settling
							? "settling"
							: ambientMotion
								? "ambient"
								: "rest";
		const transient = flight || surveyMove || surfaceReveal || scan || settling;
		if (!document.hidden && (transient || ambientMotion)) {
			nextFrameAt = now + (transient ? 0 : 1000 / 30 - 0.5);
			raf = requestAnimationFrame(frame);
		}
	}
	function startScan(
		x: number,
		z: number,
		options: Parameters<typeof beginScanPulse>[1],
	) {
		scan = beginScanPulse(performance.now(), options);
		terrainMaterial.uniforms.scanCenter.value.set(x, z);
		terrainMaterial.uniforms.scanConceal.value = options.conceals ? 1 : 0;
		terrainMaterial.uniforms.scanRadius.value = 0;
		scanRing.position.set(x, scanRing.position.y, z);
		invalidate();
	}
	function invalidate() {
		nextFrameAt = 0;
		if (
			!raf &&
			!document.hidden &&
			!disposed &&
			!contextLost &&
			sceneVisible()
		) {
			last = performance.now();
			raf = requestAnimationFrame(frame);
		}
	}
	function resize() {
		surveyMove = null;
		renderer.setSize(innerWidth, innerHeight);
		renderer.setPixelRatio(
			Math.min(devicePixelRatio, innerWidth < 700 ? 1.35 : 1.65),
		);
		camera.aspect = innerWidth / innerHeight;
		camera.updateProjectionMatrix();
		goals();
	}
	listen(window, "resize", resize);
	void document.fonts.ready.then(() => {
		if (!disposed) resize();
	});
	listen(
		window,
		"scroll",
		() => {
			if (!sceneVisible()) return;
			if (innerWidth <= 860 && canExploreScene(state)) invalidate();
			// Fixed labels follow the scene frame even when GPU motion is paused.
			else if (hasRendered) projectLabels();
		},
		{ passive: true },
	);
	listen(document, "visibilitychange", () => {
		if (document.hidden) {
			settleSurface();
			cancelTrace();
			cancelAnimationFrame(raf);
			raf = 0;
		} else invalidate();
	});
	listen(root, "pointermove", ((event: PointerEvent) => {
		if (
			event.pointerType === "touch" ||
			!canExploreScene(state) ||
			planView() ||
			(paused && !dragging)
		)
			return;
		if (!reduced.matches) {
			pointer.x = event.clientX / innerWidth - 0.5;
			pointer.y = event.clientY / innerHeight - 0.5;
		}
		if (dragging)
			targetDrag = Math.max(
				-0.35,
				Math.min(0.35, dragStart + (event.clientX - downX) * 0.002),
			);
		invalidate();
	}) as EventListener);
	listen(root, "pointerdown", ((event: PointerEvent) => {
		if (
			state.phase !== "research" ||
			planView() ||
			state.index ||
			innerWidth <= 860 ||
			event.button !== 0 ||
			event.pointerType === "touch" ||
			!(event.target as Element).closest(".research-map-space")
		)
			return;
		dragging = true;
		downX = event.clientX;
		dragStart = targetDrag;
		capturedPointer = event.pointerId;
		root.setPointerCapture(event.pointerId);
		root.dataset.dragging = "true";
	}) as EventListener);
	function endDrag() {
		dragging = false;
		delete root.dataset.dragging;
		const id = capturedPointer;
		capturedPointer = null;
		if (id !== null && root.hasPointerCapture(id))
			root.releasePointerCapture(id);
	}
	listen(window, "pointerup", endDrag);
	listen(window, "pointercancel", endDrag);
	listen(root, "lostpointercapture", endDrag);
	listen(root, "pointerleave", () => {
		if (!dragging) {
			pointer.x = 0;
			pointer.y = 0;
			invalidate();
		}
	});
	listen(window, "blur", () => {
		endDrag();
		pointer.x = 0;
		pointer.y = 0;
		invalidate();
	});
	listen(reduced, "change", () => {
		cancelTrace();
		paused = reduced.matches;
		if (paused) settleSurface();
		invalidate();
	});
	listen(renderer.domElement, "webglcontextlost", (event) => {
		event.preventDefault();
		contextLost = true;
		settleSurface();
		cancelTrace();
		cancelAnimationFrame(raf);
		raf = 0;
		root.dataset.sceneReady = "fallback";
	});
	listen(renderer.domElement, "webglcontextrestored", () => {
		contextLost = false;
		hasRendered = false;
		resize();
	});
	resize();
	goals();
	return {
		setState(next) {
			const phaseChanged =
				next.phase !== undefined && next.phase !== state.phase;
			const movingSurvey =
				phaseChanged &&
				(next.phase === "research" ||
					(state.phase === "research" && next.phase === "overview")) &&
				hasRendered &&
				!paused &&
				!reduced.matches;
			const start = movingSurvey
				? { eye: eye.clone(), look: look.clone(), offsetX, offsetY }
				: null;
			const surfaceChanged =
				next.surface !== undefined && next.surface !== state.surface;
			const cameraChanged =
				(next.phase !== undefined && next.phase !== state.phase) ||
				(next.field !== undefined && next.field !== state.field) ||
				(next.index !== undefined && next.index !== state.index) ||
				(next.reading !== undefined && next.reading !== state.reading);
			if (cameraChanged) {
				surveyMove = null;
				cancelTrace();
				if (next.reading && !state.reading) {
					if (planView()) readerDirection.set(8, 7.5, 14).normalize();
					else
						readerDirection
							.copy(eye)
							.sub(look)
							.applyAxisAngle(new THREE.Vector3(0, 1, 0), drag)
							.normalize();
				}
				targetDrag = 0;
				pointer.x = 0;
				pointer.y = 0;
				endDrag();
			}
			const surveyed =
				hasRendered &&
				!paused &&
				!reduced.matches &&
				!scan?.conceals &&
				!state.reading &&
				!next.reading &&
				next.field &&
				next.field !== state.field
					? fields.find((f) => f.id === next.field)
					: null;
			Object.assign(state, next);
			root.toggleAttribute("data-survey-plan", planView());
			if (!sceneVisible()) {
				cancelAnimationFrame(raf);
				raf = 0;
				scan = null;
				scanRing.visible = false;
				terrainMaterial.uniforms.scanConceal.value = 0;
				terrainMaterial.uniforms.scanEdge.value = 0;
				settleSurface();
				root.dataset.sceneActivity = "hidden";
				if (cameraChanged) adoptPose(cameraPose());
				return;
			}
			if (surveyed)
				startScan(surveyed.x, surveyed.z, {
					radius: 8,
					duration: 1150,
					conceals: false,
					delay: 280,
				});
			if (surfaceChanged) changeSurface(performance.now());
			if (!canExploreScene(state)) settleSurface();
			if (cameraChanged) goals();
			else appearance();
			if (start) surveyMove = { start, started: performance.now() };
			// Update the plate furniture before the next GPU frame.
			if (cameraChanged && hasRendered) projectLabels();
		},
		captureView() {
			return {
				phase: state.phase,
				field: state.field,
				index: state.index,
				eye: eye.toArray(),
				look: look.toArray(),
				offset: [offsetX, offsetY],
				drag,
				viewport: [innerWidth, innerHeight],
			} as AtlasView;
		},
		restoreView(view) {
			if (
				state.reading ||
				state.phase !== view.phase ||
				state.field !== view.field ||
				state.index !== view.index
			)
				return;
			cancelTrace();
			surveyMove = null;
			targetDrag = view.drag;
			pointer.x = 0;
			pointer.y = 0;
			if (view.viewport[0] === innerWidth && view.viewport[1] === innerHeight) {
				adoptPose({
					eye: new THREE.Vector3(...view.eye),
					look: new THREE.Vector3(...view.look),
					offsetX: view.offset[0],
					offsetY: view.offset[1],
				});
			} else goals();
			invalidate();
		},
		traceLineage(from, to, progress) {
			cancelTrace();
			const edge = lineages.find(
				(e) =>
					(e.from === from && e.to === to) || (e.from === to && e.to === from),
			);
			if (
				!edge ||
				!sceneVisible() ||
				contextLost ||
				reduced.matches ||
				innerWidth <= 860 ||
				document.hidden
			)
				return Promise.resolve(false);
			const start = {
				eye: camera.position.clone(),
				look: look.clone(),
				offsetX,
				offsetY,
			};
			const end = cameraPose(to);
			targetDrag = 0;
			drag = 0;
			pointer.x = 0;
			pointer.y = 0;
			easedPointer.x = 0;
			easedPointer.y = 0;
			return new Promise<boolean>((resolve) => {
				flight = {
					edge,
					started: performance.now(),
					duration: 950,
					reverse: from === edge.to,
					start,
					end,
					progress,
					resolve,
				};
				edge.traveler.visible = true;
				root.dataset.lineageFlight = `${from}:${to}`;
				appearance();
			});
		},
		cancelTrace,
		reset() {
			targetDrag = 0;
			pointer.x = 0;
			pointer.y = 0;
			goals();
		},
		pause(value) {
			paused = value;
			if (paused) settleSurface();
			invalidate();
		},
		dispose() {
			cancelTrace();
			disposed = true;
			cancelAnimationFrame(raf);
			for (const remove of listeners) remove();
			scene.traverse((object) => {
				if ("geometry" in object)
					(
						object.geometry as InstanceType<typeof THREE.BufferGeometry>
					).dispose();
				if ("material" in object) {
					const materials = Array.isArray(object.material)
						? object.material
						: [object.material];
					for (const material of materials) material.dispose();
				}
			});
			renderer.dispose();
			leaderLayer.dispose();
			trail?.dispose();
			renderer.domElement.remove();
		},
	};
}
