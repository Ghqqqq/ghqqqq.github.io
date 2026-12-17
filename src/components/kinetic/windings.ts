import * as T from "three";
import { FeedbackLoop } from "./loop";

const tau = 2 * Math.PI;

// Bake the occlusion of neighbouring turns once in the material coordinates
// of the winding. It stays attached to the knot when the gimbals turn.
function occlusion(p: T.Vector3, normal: T.Vector3, centers: T.Vector3[]) {
	let covered = 0;
	for (const c of centers) {
		const x = c.x - p.x,
			y = c.y - p.y,
			z = c.z - p.z;
		const dot = x * normal.x + y * normal.y + z * normal.z;
		if (dot > 0) covered += dot / (x * x + y * y + z * z) ** 2;
	}
	return Math.max(0.055, Math.exp(-covered * 0.16));
}

export function windings(mobile: boolean, softbox: T.Vector3) {
	const path = new FeedbackLoop();
	const segments = mobile ? 360 : 480;
	const wires = 24;
	const sides = wires * (mobile ? 8 : 10);
	const frames = path.computeFrenetFrames(segments, true);
	const samples = path.getSpacedPoints(72).slice(0, -1);
	const positions = [],
		colors = [],
		uvs = [],
		indices = [];
	const point = new T.Vector3(),
		normal = new T.Vector3();
	const diagram = [];
	const start = new T.Vector3(),
		next = new T.Vector3();
	const center = path.getSpacedPoints(segments);
	function section(i: number, a: number, radius: number, out: T.Vector3) {
		normal
			.copy(frames.normals[i])
			.multiplyScalar(Math.cos(a))
			.addScaledVector(frames.binormals[i], Math.sin(a));
		return out.copy(center[i]).addScaledVector(normal, radius);
	}
	for (let i = 0; i <= segments; i++) {
		const u = i / segments;
		for (let j = 0; j <= sides; j++) {
			const v = j / sides;
			// One helical lay per circuit. Duplicate the UV seam, but average
			// its normals below to keep grazing reflections continuous.
			const a = tau * (v + u);
			const flute = 0.5 + 0.5 * Math.cos(tau * v * wires);
			const radius = 0.326 + 0.035 * Math.sqrt(flute);
			section(i, a, radius, point);
			positions.push(point.x, point.y, point.z);
			uvs.push(u, v);
			const brightness =
				occlusion(point, normal, samples) * (0.21 + 0.79 * flute);
			const n = Math.round(v * wires);
			const gold = n % 8 === 0;
			colors.push(
				brightness,
				brightness * (gold ? 0.29 : 0.032),
				brightness * (gold ? 0.069 : 0.004),
			);
			if (j === sides || i === segments) continue;
			const k = i * (sides + 1) + j;
			indices.push(
				k,
				k + 1,
				k + sides + 1,
				k + sides + 1,
				k + 1,
				k + sides + 2,
			);
		}
		if (i === segments) continue;
		for (let j = 0; j < 24; j++) {
			const a = tau * (j / 24 + u);
			section(i, a, 0.365, start);
			if (!(j % 2)) {
				section(i + 1, a + tau / segments, 0.365, next);
				diagram.push(start.x, start.y, start.z, next.x, next.y, next.z);
			}
			if (!(i % (segments / 60))) {
				section(i, a + tau / 24, 0.365, next);
				diagram.push(start.x, start.y, start.z, next.x, next.y, next.z);
			}
		}
	}
	const geometry = new T.BufferGeometry();
	geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
	geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
	geometry.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
	geometry.setIndex(indices);
	geometry.computeVertexNormals();
	const normals = geometry.getAttribute("normal");
	function weld(a: number, b: number) {
		normal
			.fromBufferAttribute(normals, a)
			.add(point.fromBufferAttribute(normals, b))
			.normalize();
		for (const k of [a, b]) normals.setXYZ(k, normal.x, normal.y, normal.z);
	}
	for (let i = 0; i <= segments; i++)
		weld(i * (sides + 1), i * (sides + 1) + sides);
	for (let j = 0; j <= sides; j++) weld(j, segments * (sides + 1) + j);

	const phase = { value: 0 };
	const weave = { value: 1 };
	const shades = Array.from({ length: 3 }, () => ({
		local: { value: new T.Matrix4() },
		radius: { value: 0 },
	}));
	const lacquer = new T.MeshPhysicalMaterial({
		vertexColors: true,
		roughness: 0.235,
		metalness: 0.78,
		anisotropy: 0.67,
		clearcoat: 0.81,
		clearcoatRoughness: 0.105,
		ior: 1.52,
	});
	lacquer.onBeforeCompile = (shader) => {
		shader.uniforms.phase = phase;
		shader.uniforms.softbox = { value: softbox };
		shader.uniforms.weave = weave;
		shader.uniforms.sleeves = {
			value: shades.map((shade) => shade.local.value),
		};
		shader.uniforms.radii = {
			value: shades.map((shade) => shade.radius.value),
		};
		// Project the softbox ray onto each annular race. The penumbra widens
		// with distance; no shadow maps or additional passes are required.
		shader.vertexShader = `
			uniform mat4 sleeves[3];
			uniform vec3 softbox;
			uniform float radii[3];
			varying float shade;
			varying vec2 lay;
			varying vec3 spoolLight;
			${shader.vertexShader}`.replace(
			"#include <begin_vertex>",
			`#include <begin_vertex>
			lay = uv;
			spoolLight = normalize(mat3(viewMatrix)*softbox);
			shade = 1.;
			vec3 ray = normalize(softbox * mat3(modelMatrix));
			for(int i=0; i<3; i++) {
				vec3 p = (sleeves[i] * vec4(position,1.)).xyz;
				vec3 dir = normalize(mat3(sleeves[i]) * ray);
				float t = -p.z / (dir.z + (dir.z>=0. ? .0001 : -.0001));
				float d = abs(length(p.xy + dir.xy * t) - radii[i]);
				float w = .14 + .17 * max(0.,t);
				float coverage = 1. - smoothstep(.06, w + .07, d);
				shade *= 1. - .56 * coverage * smoothstep(0.,.13,t) * smoothstep(.03,.34,abs(dir.z));
			}`,
		);
		shader.fragmentShader =
			`uniform float phase, weave; varying vec2 lay; varying float shade; varying vec3 spoolLight;\n${shader.fragmentShader}`
				.replace(
					"#include <roughnessmap_fragment>",
					`#include <roughnessmap_fragment>
					float widthUV = fwidth(lay.y);
					float score = sin(6.283185 * 312. * lay.y + 0.45 * sin(50.265 * lay.x));
					roughnessFactor += .063 * score * (1. - smoothstep(.0002,.002, widthUV));`,
				)
				.replace(
					"#include <emissivemap_fragment>",
					`
				if (weave < 1.) {
					float filament = mod(floor(lay.y * 24. + .5), 24.);
					float path = fract(lay.x - floor(filament / 8.) / 3.);
					float tip = 1.38 * weave - .052 * mod(filament, 8.) - path;
					if (tip < 0.) discard;
					totalEmissiveRadiance += vec3(4.5,1.27,.15) * (1. - smoothstep(0.,.035,tip));
				}
				float t = fract(3. * lay.x - phase + 0.055 * cos(6.283 * lay.y));
				float current = smoothstep(0.6, 1., t) * (1. - smoothstep(0.94, 1., t));
				float strand = pow(max(0., cos(18.85 * lay.y)), 6.);
				totalEmissiveRadiance += diffuseColor.rgb * vec3(0.41,0.14,0.03)
					+ vec3(1.,0.135,0.012) * diffuseColor.r * strand * (0.6 + 4.8 * current);
			`,
				)
				.replace(
					"#include <opaque_fragment>",
					`// Beer-Lambert absorption through the tinted enamel, greatest at grazing angles.
					vec3 eye = normalize(vViewPosition);
					float thickness = 1. / max(.22,abs(dot(normal, eye)));
					// A longitudinal lobe follows the actual helical tangent of the wire.
					vec3 halfRay = normalize(spoolLight + eye);
					float along = dot(halfRay, normalize(tbn[0]));
					float satin = exp(-115. * along * along) * pow(max(0.,dot(normal,halfRay)), 7.);
					outgoingLight += satin * vec3(1.18,.67,.28) * (.18 + .82 * diffuseColor.r);
					outgoingLight *= shade * exp(-vec3(.015,.108,.19) * thickness);
					#include <opaque_fragment>`,
				);
	};
	const knot = new T.Mesh(geometry, lacquer);
	const skeleton = new T.BufferGeometry();
	skeleton.setAttribute("position", new T.Float32BufferAttribute(diagram, 3));
	const contours = new T.LineSegments(
		skeleton,
		new T.LineBasicMaterial({
			color: 0xff7946,
			transparent: true,
			opacity: 0.52,
			depthWrite: false,
		}),
	);
	knot.add(contours);
	return { knot, contours, phase, shades, weave };
}
