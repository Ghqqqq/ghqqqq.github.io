import { type BridgeFrame, bridgeEvent } from "../edition-bridge";
import { renderQuality } from "../render-quality";
import { createRenderer } from "../renderer";
import {
	type FieldId,
	fieldForPaper,
	fields,
	isCobaltPhase,
	type Paper,
	type Phase,
	type SurfaceMode,
} from "./atlas-data";
import { cloudBanks, weatherLight } from "./clouds";
import { fieldQuietWeights, terrainFieldWeights } from "./field-lighting";
import { layoutFieldTags } from "./field-tags";
import { createLeaderLayer } from "./leader-layer";
import { precipitation } from "./precipitation";
import { loadRelief, surfaceHeight } from "./relief";
import { canExploreScene, needsAmbientFrames } from "./render-policy";
import { createResearchTrail } from "./research-trail";
import { beginScanPulse, type ScanPulse, sampleScanPulse } from "./scan-pulse";
import { spindrift } from "./spindrift";
import {
	beginSurfaceReveal,
	type SurfaceReveal,
	sampleSurfaceReveal,
} from "./surface-reveal";
import { coastline, createSurveyBase } from "./survey-base";
import { terrainElevation } from "./terrain";
import { bakeTerrainLighting } from "./terrain-lighting";
import {
	fieldGrowth,
	horizonMap,
	horizonSample,
	surveyHeight,
	surveyVertex,
} from "./uplift";
import { resolveWeather, type Weather, weatherSystem } from "./weather";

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
	weather: Weather;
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
	const detail = innerWidth < 700 ? 430 : 670;
	const [THREE, relief] = await Promise.all([
		import("three"),
		loadRelief(detail).catch(() => null),
	]);
	const device = createRenderer(THREE.WebGLRenderer, false);
	if (!device) {
		root.dataset.sceneReady = "fallback";
		return null;
	}
	const renderer = device;
	const quality = renderQuality();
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
	const segments = relief ? detail : innerWidth < 700 ? 206 : 344;
	const depthSegments = Math.round((segments * 28) / 34);
	const terrainGeometry = new THREE.PlaneGeometry(
		34,
		28,
		segments,
		depthSegments,
	);
	terrainGeometry.rotateX(-Math.PI / 2);
	const positions = terrainGeometry.getAttribute("position");
	const heights = relief?.heights ?? new Float32Array(positions.count);
	const regionWeights = new Float32Array(positions.count * 3);
	for (let i = 0; i < positions.count; i++) {
		if (!relief)
			heights[i] = terrainElevation(
				positions.getX(i),
				positions.getZ(i),
				fields,
			);
		positions.setY(i, heights[i]);
		if (heights[i] < coastline - 0.18) continue;
		regionWeights.set(
			terrainFieldWeights(positions.getX(i), positions.getZ(i), fields),
			i * 3,
		);
	}
	const elevation = surfaceHeight(heights, segments + 1);
	const indices = terrainGeometry.getIndex()!;
	let visible = 0;
	for (let cursor = 0; cursor < indices.count; cursor += 3) {
		const a = indices.getX(cursor),
			b = indices.getX(cursor + 1),
			c = indices.getX(cursor + 2);
		if (Math.max(heights[a], heights[b], heights[c]) < coastline) continue;
		indices.setX(visible++, a);
		indices.setX(visible++, b);
		indices.setX(visible++, c);
	}
	terrainGeometry.setIndex(
		new THREE.BufferAttribute(indices.array.slice(0, visible), 1),
	);
	terrainGeometry.setAttribute(
		"runoff",
		new THREE.Uint8BufferAttribute(
			relief?.drainage ?? new Uint8Array(positions.count),
			1,
			true,
		),
	);
	terrainGeometry.setAttribute(
		"fieldWeights",
		new THREE.Float32BufferAttribute(regionWeights, 3),
	);
	const fieldQuiet = new THREE.Vector3();
	const targetFieldQuiet = new THREE.Vector3();
	const uplift = new THREE.Vector3(1, 1, 1);
	const targetLift = uplift.clone();
	const horizon = new THREE.DataTexture(
		horizonMap(heights, regionWeights),
		segments + 1,
		depthSegments + 1,
	);
	horizon.minFilter = horizon.magFilter = THREE.LinearFilter;
	horizon.needsUpdate = true;
	terrainGeometry.setAttribute(
		"terrainLight",
		new THREE.Float32BufferAttribute(
			relief?.lighting ??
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
	const sky = resolveWeather(
		new URLSearchParams(location.search).get("weather"),
	);
	const atmosphere = weatherSystem(sky);
	const weather = new THREE.Vector4();
	const weatherBounds = new THREE.Vector2();
	const terrainMaterial = new THREE.ShaderMaterial({
		transparent: true,
		depthWrite: true,
		uniforms: {
			datum: { value: coastline },
			uplift: { value: uplift },
			horizon: { value: horizon },
			weather: { value: weather },
			weatherBounds: { value: weatherBounds },
			banks: { value: [] as InstanceType<typeof THREE.Vector4>[] },
			base: { value: new THREE.Color(0x307cd4) },
			valley: { value: new THREE.Color(0x051452) },
			summit: { value: new THREE.Color(0xf3ffff) },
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
			${surveyVertex}
			attribute float runoff; varying float channel;
			attribute vec3 fieldWeights; varying vec3 regionWeights;
			attribute vec2 terrainLight; varying vec2 bakedLight;
			attribute float terrainRidge; varying float ridgeWeight;
			varying vec3 terrainNormal; varying vec3 terrainPosition;
			varying float distanceToCamera;
			void main() {
				regionWeights = fieldWeights;
				channel = runoff;
				bakedLight = terrainLight;
				ridgeWeight = terrainRidge;
				vec3 ground = position;
				ground.y = surfaceHeight(ground.y,fieldWeights);
				vec3 scaled = vec3(normal.xz * dot(uplift,fieldWeights), normal.y).xzy;
				terrainNormal = normalize(mat3(modelMatrix) * scaled);
				terrainPosition = (modelMatrix * vec4(ground, 1.0)).xyz;
				vec4 v = modelViewMatrix * vec4(ground, 1.0);
				distanceToCamera = -v.z;
				gl_Position = projectionMatrix * v;
			}`,
		fragmentShader: `
			${horizonSample}
			${weatherLight}
			varying float channel;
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
			float grit(vec2 cell) {
				vec3 q = fract(cell.xyx * vec3(.1031,.11369,.13787));
				q += dot(q,q.yzx + 19.19);
				return fract((q.x+q.y)*q.z);
			}
			float drift(vec2 p) {
				vec2 cell = floor(p);
				vec2 f = smoothstep(0.,1.,fract(p));
				return mix(mix(grit(cell),grit(cell+vec2(1,0)),f.x),
					mix(grit(cell+vec2(0,1)),grit(cell+1.),f.x),f.y);
			}
			float contour(float height, float interval) {
				float level = height / interval;
				float distance = abs(fract(level + 0.5) - 0.5);
				float width = max(fwidth(level), 0.001);
				return (1.0 - smoothstep(0.2, 1.0, distance / width)) * min(1.0, 0.13 / width);
			}
			float sunlight(vec3 at, vec3 sun) {
				float reach = 0.14;
				float obstruction = 0.;
				for(int i=0;i<10;i++) {
					vec3 ray = at + reach*sun;
					float block = heightAt(ray.xz) - ray.y - .055;
					obstruction = max(obstruction, smoothstep(0.,.16+reach*.083,block));
					reach *= 1.54;
				}
				return 1. - .64*obstruction;
			}
			void main() {
				if (terrainPosition.y < datum) discard;
				float quiet = smoothstep(0.08, 0.92, dot(regionWeights, fieldQuiet));
				float lineClarity = mix(1.0, 0.36, quiet);
				vec3 face = normalize(cross(dFdx(terrainPosition), dFdy(terrainPosition)));
				float slicing = 4.0 * contourMode * (1.0 - contourMode);
				vec3 n = normalize(mix(terrainNormal, face, .135+.69*slicing));
				vec3 viewDirection = normalize(cameraPosition - terrainPosition);
				vec3 lightDirection = normalize(vec3(-0.65 + sin(clock * 0.1) * 0.26 + surfacePointer.x, 0.83, 0.6 + surfacePointer.y));
				float diffuse = max(0.0, dot(n, lightDirection));
				float halfLight = max(0.0, dot(n, normalize(lightDirection + viewDirection)));
				float localFocus = exp(-dot(terrainPosition.xz - focus, terrainPosition.xz - focus) / 14.);
				float hRock = terrainPosition.y;
				float slope = max(0., n.y);
				vec2 ground = terrainPosition.xz;
				float driftField = drift(ground * 2.15);
				float snowLine = hRock + .86*slope + .2*ridgeWeight + .45*(driftField-.5)
					+ .27*n.x + .35*(1.-bakedLight.y);
				snowLine += weather.z * (.22 + .81*slope + .19*driftField) - .21*weather.y;
				float snow = smoothstep(2.18,3.44,snowLine) * (.17+.83*smoothstep(.15,.81,slope));
				float shadow = mix(sunlight(terrainPosition,lightDirection),bakedLight.y,.16) * (.22+.78*bakedLight.x);
				shadow *= canopy(terrainPosition,lightDirection) * (1.-.21*weather.y);
				float rim = pow(1.-clamp(dot(viewDirection,n),0.,1.),3.);
				float runoff = smoothstep(.1,.75,channel);
				float bedding = hRock*24.+ground.x*1.72+driftField*3.;
				float strata = cos(bedding)*.075*(1.-smoothstep(.9,2.7,fwidth(bedding)));
				vec3 basalt = mix(valley,base,smoothstep(.35,2.97,hRock));
				basalt *= 1. + strata - runoff*.28;
				vec3 ice = mix(vec3(.075,.38,.88),summit, smoothstep(.04,.98,snow));
				float crack = hRock*7.+ground.y*1.21+ground.x*.92+drift(ground*3.)*1.67;
				float fracture = contour(crack,3.6)*(.35+.65*runoff);
				ice *= 1. - vec3(.74,.46,.22)*fracture;
				vec3 color = mix(basalt,ice,snow);
				color *= (.105 + 1.23 * diffuse) * shadow;
				color += vec3(.005,.015,.089) * (.52 + .48*bakedLight.x);
				color += vec3(.018,.108,.26) * (.12 + .62*ridgeWeight) * (.19+.81*diffuse);
				float crystal = pow(halfLight,96.) * (.085 + .54*snow);
				color += summit * (crystal + (.085 + .23*snow)*rim) * shadow;
				// Thin, blue light through the leeward ice, with a hint of moving
				// valley mist shaded by the precomputed mountain horizons.
				color += vec3(.063,.32,.48) * max(0.,1.-slope) * snow * (.25+.75*ridgeWeight);
				float mist = exp(-pow(abs(hRock-1.29)*1.78,2.)) * (1.-bakedLight.x)
					* drift(ground*.59 + vec2(clock*.034,clock*.012));
				color = mix(color, vec3(.32,.59,.98), .56*mist);
				if(weather.y>.001) {
					float wet = weather.y * (1.-.63*snow);
					float gleam = pow(halfLight,45.) * (.3+.7*slope);
					float rivulet = runoff * (.54+.46*sin(hRock*22.+clock*6.+driftField*6.));
					color = color*(1.-wet*.26) + wet*(vec3(.38,.72,1.)*gleam
						+ vec3(.034,.26,.52)*rivulet + vec3(.006,.02,.066)*slope);
				}
				color = mix(color, color*vec3(.76,.86,.96)+vec3(.052,.096,.147),weather.z*snow);
				float lines = max(contour(hRock, .16)*.103, contour(hRock, .8)*.41);
				color = mix(color, vec3(.47,.86,.99), lines * lineClarity * (1.-.72*snow));
				color += vec3(.19,.46,.69)*localFocus*focusStrength;
				color = mix(color, vec3(.06,.29,.74), contour(hRock - datum, .13)*.28 * (1.-smoothstep(.32,.85,hRock)));
				vec3 technical = mix(valley, vec3(.019,.131,.48),smoothstep(.2,4.2,hRock)) * (.54 + .52 * diffuse) * (.68+.32*shadow);
				float ink = max(contour(hRock-datum, .14) * .61, contour(hRock-datum, .7));
				technical = mix(technical, vec3(0.64, 0.91, 1.), ink * lineClarity);
				float h = smoothstep(0.0, 6.0, terrainPosition.y);
				float front = mix(-0.16, 1.16, contourMode);
				float developed = 1.0 - smoothstep(front - 0.12, front + 0.12, h);
				float edge = exp(-pow(abs(h - front) / 0.045, 2.0)) * slicing;
				color = mix(color, technical, developed);
				float seam = contour((hRock-datum)/1.14, .42);
				color += summit * (edge * .29 + seam * slicing * .47);
				float scanDistance = length(terrainPosition.xz - scanCenter);
				color = mix(color, technical, scanConceal * smoothstep(scanRadius - 0.9, scanRadius + 0.1, scanDistance));
				float scanFront = scanEdge * exp(-pow((scanDistance - scanRadius) / 0.32, 2.0));
				color = mix(color, vec3(0.97, 1.0, 0.62), scanFront * 0.6);
				color = mix(color, mix(fogColor, color * 0.86, 0.72), quiet);
				float fog = exp(-max(0.0, distanceToCamera - 35.0) * 0.006);
				color = mix(fogColor, color, fog);
				gl_FragColor = vec4(color, strength);
				#include <colorspace_fragment>
			}`,
	});
	const terrain = new THREE.Mesh(terrainGeometry, terrainMaterial);
	scene.add(terrain);
	const clouds = cloudBanks(THREE, terrainMaterial.uniforms, innerWidth < 700);
	terrainMaterial.uniforms.banks.value = clouds.centers;
	const showers = precipitation(
		THREE,
		terrainMaterial.uniforms,
		innerWidth < 700,
	);
	scene.add(clouds.mesh, showers.mesh);
	const mist = spindrift(THREE, terrainMaterial.uniforms, innerWidth < 700);
	scene.add(mist.cloud);
	function displayHeight(x: number, z: number) {
		const [a, b, c] = terrainFieldWeights(x, z, fields);
		return surveyHeight(
			elevation(x, z),
			coastline,
			uplift.x * a + uplift.y * b + uplift.z * c,
			terrainMaterial.uniforms.contourMode.value,
		);
	}

	const surveyBase = createSurveyBase(
		THREE,
		heights,
		segments + 1,
		depthSegments + 1,
		terrainMaterial.uniforms.contourMode,
	);
	scene.add(surveyBase.group);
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
	const publicationYears = fields.map((field) =>
		selected.filter((p) => fieldForPaper(p) === field.id).map((p) => p.year),
	);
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
		root,
		uplift,
		terrainMaterial.uniforms.contourMode,
		displayHeight,
		weather,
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
	const counts = fieldLabels.map(
		(label) => label.querySelector<HTMLElement>(".field-pin-count")!,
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
		weather: sky,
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
	const portrait = document.querySelector<HTMLDialogElement>("#robin-view");
	const game = document.querySelector<HTMLDialogElement>("#snake-board-wrap");
	const sceneVisible = () =>
		isCobaltPhase(state.phase) && !portrait?.open && !game?.open;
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
	// Tall plates can show more of the ridges from above without clipping the dial.
	function overviewLift(box = sceneBox()) {
		if (!box || state.phase !== "overview" || innerWidth <= 860) return 0;
		return THREE.MathUtils.smoothstep(box.height / box.width, 0.72, 1.06);
	}
	// Tie the projections to the document's plate, including while scrolling.
	function framing(box: DOMRect) {
		const small = innerWidth <= 860;
		if (planView()) {
			const head = small ? 70 : 174;
			const foot = small ? 0 : 142;
			const height = Math.max(172, box.height - head - foot);
			return { center: box.top + head + height / 2, height };
		}
		const center = box.height * (small ? 0.33 : 0.51);
		return {
			center: box.top + center,
			height: (box.height - center - (small ? 54 : 58)) * 2,
		};
	}
	function composeCamera(pose: Pose, readingId = state.reading) {
		if (state.phase !== "overview" && state.phase !== "research") return;
		const box = sceneBox();
		// Layout must stay current even while the portrait suspends the renderer.
		if (!box) return;
		const reader = document.querySelector<HTMLElement>("[data-atlas-reader]");
		const readingWidth =
			innerWidth - (reader?.offsetWidth ?? Math.min(760, innerWidth * 0.57));
		const width = readingId ? readingWidth * 0.92 : box.width;
		const plate = framing(box);
		const height = readingId ? innerHeight * 0.75 : plate.height;
		const centerX = readingId ? readingWidth / 2 : box.left + box.width / 2;
		pose.offsetX = 0.5 - centerX / innerWidth;
		pose.offsetY = readingId ? 0 : 0.5 - plate.center / innerHeight;
		const direction = pose.eye.clone().sub(pose.look).normalize();
		const right = new THREE.Vector3()
			.crossVectors(new THREE.Vector3(0, 1, 0), direction)
			.normalize();
		const up = new THREE.Vector3().crossVectors(direction, right).normalize();
		const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
		const tanX =
			((tan * Math.max(200, width)) / innerHeight) *
			(0.9 + 0.08 * overviewLift(box));
		const tanY =
			((tan * Math.max(172, height)) / innerHeight) *
			(planView() ? 1.02 : 0.97);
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
		if (!paperPoint) {
			includePoint(origin.clone());
			for (let i = 0; i < 32; i++) {
				const angle = (i * Math.PI) / 16;
				const radius = planView() ? 13.35 : 13.95;
				includePoint(
					new THREE.Vector3(
						Math.cos(angle) * radius,
						-1.15,
						Math.sin(angle) * radius - 1,
					),
				);
			}
		}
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
			targetEye.set(9, 12.2 + 6.4 * overviewLift(), 25);
			targetLook.set(0, 1.15, -0.9);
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
	let lastYear: number | undefined;
	function updateYear() {
		const through =
			state.phase === "overview" && !state.reading
				? (trail?.through() ?? Infinity)
				: Infinity;
		if (lastYear === through) return;
		lastYear = through;
		publicationYears.forEach((years, i) => {
			const { count, lift } = fieldGrowth(years, through);
			targetLift.setComponent(i, lift);
			const label = counts[i];
			if (label) {
				label.textContent =
					count + (count === 1 ? " selected work" : " selected works");
			}
		});
		if (!hasRendered || state.reading || state.phase !== "overview")
			uplift.copy(targetLift);
	}
	function appearance() {
		updateYear();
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
				state.phase === "overview" ||
				state.reading === id ||
				state.previewPaper === id ||
				connected
					? markerMaterial
					: inactiveMaterial;
			mesh.visible =
				!!connected ||
				state.reading === id ||
				(!!paper.selected &&
					((state.phase === "research" && !state.index) ||
						(state.phase === "overview" &&
							paper.year <= (trail?.through() ?? Infinity))));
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

		trail?.project(camera, state.phase === "overview" && !state.reading, box);
		const summits = fieldLabels.map((label, slot) => {
			const field = fields.find((f) => f.id === label.dataset.fieldPin)!;
			const point = new THREE.Vector3(
				field.x,
				displayHeight(field.x, field.z) + 0.1,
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
					: !box ||
						x < box.left ||
						x > innerWidth - 40 ||
						y < 168 ||
						y > innerHeight - 80);
			if (label.hidden) fieldLeaders.get(field.id)!.hide();
			return { label, field, slot, x, y };
		});
		const shownSummits = summits.filter((summit) => !summit.label.hidden);
		const tags = layoutFieldTags(shownSummits, innerWidth, fields.length, box);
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
				readingLabel.style.width = `${width}px`;
				const top = Math.max(
					90,
					Math.min(innerHeight - readingLabel.offsetHeight - 30, y + 56),
				);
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
	let sizeChanged = true;
	let nextFrameAt = 0;
	let renderCount = 0;
	let bridge = 0;
	const peaks = fields.map(
		(f) => new THREE.Vector3(f.x, elevation(f.x, f.z), f.z),
	);
	const projected = new THREE.Vector3();
	listen(window, bridgeEvent, (event) => {
		const frame = (event as CustomEvent<BridgeFrame>).detail;
		bridge = frame.amount;
		for (const peak of peaks) {
			peak.y = displayHeight(peak.x, peak.z);
			projected.copy(peak).applyMatrix4(terrain.matrixWorld).project(camera);
			frame.pins.push({
				x: ((projected.x + 1) * innerWidth) / 2,
				y: ((1 - projected.y) * innerHeight) / 2,
			});
		}
		invalidate();
	});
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
		const growing = uplift.distanceToSquared(targetLift) > 0.000002;
		if (growing && !paused && !reduced.matches)
			uplift.lerp(targetLift, 1 - Math.exp(-dt * 5.6));
		else uplift.copy(targetLift);
		if (surfaceReveal) {
			const sample = sampleSurfaceReveal(surfaceReveal, now);
			terrainMaterial.uniforms.contourMode.value = sample.value;
			if (sample.done) surfaceReveal = null;
		}
		if (ambientMotion) time += dt;
		if (canExploreScene(state)) {
			const box = sceneBox();
			if (box) {
				targetOffsetY = 0.5 - framing(box).center / innerHeight;
				if (!surveyMove) offsetY = targetOffsetY;
			}
		}
		const blend =
			!hasRendered || sizeChanged || reduced.matches || paused
				? 1
				: 1 - Math.exp(-dt * 4.2);
		const inputBlend =
			!hasRendered || reduced.matches || paused ? 1 : 1 - Math.exp(-dt * 11);
		fieldQuiet.lerp(
			targetFieldQuiet,
			!hasRendered || paused || reduced.matches ? 1 : inputBlend,
		);
		const rest = paused && state.phase === "overview" && !state.reading;
		const pointerX = rest
			? easedPointer.x
			: ambientMotion && !planView()
				? pointer.x
				: 0;
		const pointerY = rest
			? easedPointer.y
			: ambientMotion && !planView()
				? pointer.y
				: 0;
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
		const reliefVisibility =
			(1 - terrainMaterial.uniforms.contourMode.value) *
			(1 - bridge) *
			(state.reading || state.index ? 0 : 1);
		const skyVisibility = state.phase === "overview" ? reliefVisibility : 0;
		const conditions = atmosphere.update(
			state.weather,
			ambientMotion && skyVisibility > 0.01 ? dt : 0,
			!hasRendered || paused || !skyVisibility,
		);
		weather.fromArray(conditions).multiplyScalar(skyVisibility);
		if (root.dataset.sky !== atmosphere.sky) root.dataset.sky = atmosphere.sky;
		mist.update(reliefVisibility, weather.w, weather.y, weather.z);
		clouds.update(time, weather.x, weather.y);
		terrainMaterial.uniforms.surfacePointer.value.set(
			easedPointer.x * 0.75,
			easedPointer.y * 0.7,
		);
		terrainMaterial.uniforms.focusStrength.value = THREE.MathUtils.lerp(
			terrainMaterial.uniforms.focusStrength.value,
			state.hovered || state.field ? 1 : 0,
			blend,
		);
		surveyBase.group.visible = blue;
		markerMaterial.visible = blue;
		const trailMoving = trail?.update(
			time,
			blue && !state.index,
			state.phase === "overview",
			paused || reduced.matches ? 1 : inputBlend,
		);
		let markersSettling = false;
		for (const [id, marker] of paperMarkers) {
			if (marker.visible)
				marker.position.y =
					displayHeight(marker.position.x, marker.position.z) + 0.09;
			const edge =
				flight?.edge ?? lineages.find((e) => e.to === state.lineageFocus);
			const size =
				state.phase === "overview"
					? 1.85
					: state.reading === id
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
		const interacting = !!(
			dragging ||
			flight ||
			surveyMove ||
			surfaceReveal ||
			scan
		);
		const ratio = quality.sample(
			now,
			interacting,
			!interacting && !ambientMotion,
		);
		// Resizing clears WebGL's buffer. Commit it in the same frame as the draw.
		if (sizeChanged || renderer.getPixelRatio() !== ratio) {
			renderer.setDrawingBufferSize(innerWidth, innerHeight, ratio);
			sizeChanged = false;
		}
		scene.scale.y = 1 - 0.83 * bridge;
		scene.position.y = -1.2 * (1 - scene.scale.y);
		if (skyVisibility > 0) {
			// Fade the weather before the moving annotation baselines.
			camera.updateMatrixWorld();
			const box = sceneFrames.overview!.getBoundingClientRect();
			let top = box.top;
			if (innerWidth > 860) {
				let high = Infinity;
				for (const field of fields) {
					projected
						.set(field.x, displayHeight(field.x, field.z) + 0.1, field.z)
						.project(camera);
					high = Math.min(high, (1 - projected.y) * innerHeight * 0.5);
				}
				top = Math.max(top, high - 55);
			}
			weatherBounds.set(
				(innerHeight - top - 18) * ratio,
				(innerHeight - top) * ratio,
			);
		}
		showers.update(
			renderer.domElement.width,
			renderer.domElement.height,
			ratio * (innerWidth <= 860 ? 0.78 : 1),
		);
		renderer.render(scene, camera);
		renderCount++;
		if (inspect) {
			root.dataset.weatherWeights = JSON.stringify(weather.toArray());
			root.dataset.uplift = JSON.stringify(uplift.toArray());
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
		// Unhide the annotation layer before measuring the first frame. A
		// reduced-motion visit may never get a second frame to correct it.
		if (root.dataset.sceneReady !== "true") root.dataset.sceneReady = "true";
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
		const settling =
			growing ||
			trailMoving ||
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
		sizeChanged = true;
		quality.resize(innerWidth, innerHeight, devicePixelRatio);
		renderer.domElement.style.width = `${innerWidth}px`;
		renderer.domElement.style.height = `${innerHeight}px`;
		camera.aspect = innerWidth / innerHeight;
		camera.updateProjectionMatrix();
		goals();
	}
	listen(window, "resize", resize);
	if (portrait) listen(portrait, "close", invalidate);
	if (game) listen(game, "close", invalidate);
	if (trail?.control) {
		listen(trail.control, "input", () => {
			trail.change(true);
			appearance();
		});
	}
	void document.fonts.ready.then(() => {
		if (!disposed) resize();
	});
	listen(
		window,
		"scroll",
		() => {
			if (!sceneVisible()) return;
			if (canExploreScene(state)) invalidate();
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
			(event.pointerType === "touch" && !dragging) ||
			!canExploreScene(state) ||
			planView() ||
			(paused && !dragging)
		)
			return;
		if (!reduced.matches && event.pointerType !== "touch") {
			pointer.x = event.clientX / innerWidth - 0.5;
			pointer.y = event.clientY / innerHeight - 0.5;
		}
		if (dragging && capturedPointer === event.pointerId)
			targetDrag = Math.max(
				-0.59,
				Math.min(
					0.43,
					dragStart -
						(event.clientX - downX) / Math.max(300, innerWidth * 0.41),
				),
			);
		invalidate();
	}) as EventListener);
	listen(root, "pointerdown", ((event: PointerEvent) => {
		if (
			state.phase !== "overview" ||
			!canExploreScene(state) ||
			event.button !== 0 ||
			!event.isPrimary ||
			!(event.target as Element).closest(".opening-map-space")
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
			if (paused) easedPointer.x = easedPointer.y = 0;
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
			surveyBase.dispose();
			mist.dispose();
			clouds.dispose();
			horizon.dispose();
			renderer.dispose();
			leaderLayer.dispose();

			renderer.domElement.remove();
		},
	};
}
