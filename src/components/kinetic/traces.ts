import * as T from "three";
import { decodePrint, printPoint } from "./fingerprint";

// Every family of threads has two shapes in world space. As its ring opens,
// the long orbital paths contract into a rose with one lobe per paper.
const vertex = `
uniform float clock, family, spread, radius, papers, attention, compact, detail;
uniform float imprint;
attribute vec3 printSample;
uniform mat4 bearing;
varying float strength;
varying float glint;
const float tau = 6.283185307;
void main() {
	float theta = position.x * tau;
	float lane = position.y;
	float t = theta + clock * (0.049 + family * 0.007);
	float flow = t * 3. + lane * 1.45 + family * 1.34;
	float r = 3.62 + (lane - 0.36) * 1.19 + 0.35 * sin(flow + t)
		+ 0.25 * cos(family * 2.4 + 2. * t);
	vec3 free = vec3(
		r * (1.19 - compact * .20) * cos(t),
		r * (.46 + family * .09) * sin(t),
		r * .77 * sin(t + family * .52) - 1.94
	);
	free.y += 0.56 * sin(flow - .24 * clock) + 0.56 * cos(2. * t + lane * 1.9);
	float bank = .37 - family * .49 + .14 * sin(clock * .12 + family);
	free.xy = mat2(cos(bank),sin(bank),-sin(bank),cos(bank)) * free.xy;
	vec4 full = modelMatrix * vec4(free,1.);

	float a = theta + tau * (0.25 / papers);
	float arch = 0.5 + 0.5 * cos(theta * papers + 1.35 * (lane - 0.5));
	float cut = (radius - 0.19) * (.16 + .34 * lane + .49 * arch);
	float z = 0.12 * sin(theta * papers - 3. * lane) + 0.03;
	vec3 original = vec3(cut * cos(a), cut * sin(a), z);
	vec3 study = printSample * vec3(vec2((radius - .2) * .55), .5);
	vec4 dial = bearing * vec4(mix(original, study, imprint), 1.);
	vec4 world = mix(full, dial, spread);
	gl_Position = projectionMatrix * viewMatrix * world;

	float chase = cos(2. * theta - 0.76 * clock + family * 2.1 + .57 * lane);
	glint = pow(max(0.,chase),48.) * (0.32 + 0.68 * position.z);
	float shadow = smoothstep(-3.4, 1.1, free.z) * .85 + .15;
	float attenuation = mix(.5, 1., sin(lane * 3.14159));
	strength = mix((.13 + .14 * position.z) * shadow * attenuation, .125 + .16 * position.z, spread);
	strength *= 1. + 1.36 * attention;
	gl_PointSize = detail * (0.85 + 1.8 * glint);
}
`;

const fragment = `
varying float strength, glint;
uniform float family, dark, spread, attention, fade;
uniform vec4 frame;
uniform vec2 center;
void main() {
	vec2 relative = abs(gl_FragCoord.xy - center) / frame.zw;
	float edge = (1. - smoothstep(.71, 1., relative.x)) * (1. - smoothstep(.79,1.,relative.y));
	vec3 cold = mix(vec3(.046,.12,.2), vec3(.40,.57,.76), dark);
	vec3 metal = mix(vec3(.18,.115,.07), vec3(.94,.65,.39), dark);
	vec3 color = mix(cold, metal, step(.5,family) * step(family,1.5));
	color = mix(color, vec3(1.,.19,.035), attention * .84);
	color = mix(color, vec3(1.,.76,.41), glint);
	float alpha = (strength + .18 * glint) * edge;
	#ifdef PLOT_POINTS
		alpha *= (1. - smoothstep(.24,.5,length(gl_PointCoord - .5))) * 3.;
	#endif
	gl_FragColor = vec4(color,alpha*fade);
	#include <colorspace_fragment>
}
`;

export function traces(
	index: number,
	radius: number,
	papers: number,
	mobile: boolean,
) {
	const steps = mobile ? 168 : 256,
		lanes = mobile ? 13 : 23;
	const paths = [],
		dots = [];
	for (let i = 0; i < lanes; i++) {
		const lane = i / (lanes - 1);
		const major = i % 6 === 0 ? 1 : 0;
		for (let k = 0; k < steps; k++) {
			paths.push(k / steps, lane, major, (k + 1) / steps, lane, major);
			if ((k * 53 + 31 * i) % 17 === 1)
				dots.push(k / steps, lane + 0.08 * Math.sin(91 * k), 1);
		}
	}
	const uniforms = {
		clock: { value: 0 },
		family: { value: index },
		radius: { value: radius },
		papers: { value: Math.max(1, papers) },
		spread: { value: 0 },
		attention: { value: 0 },
		imprint: { value: 0 },
		fade: { value: 1 },
		dark: { value: 1 },
		compact: { value: Number(mobile) },
		detail: { value: 1 },
		bearing: { value: new T.Matrix4() },
		frame: { value: new T.Vector4() },
		center: { value: new T.Vector2() },
	};
	const ink = (dots: boolean) =>
		new T.ShaderMaterial({
			vertexShader: vertex,
			fragmentShader: fragment,
			transparent: true,
			depthWrite: false,
			uniforms,
			defines: dots ? { PLOT_POINTS: 1 } : {},
		});
	const path = (data: number[]) =>
		new T.BufferGeometry()
			.setAttribute("position", new T.Float32BufferAttribute(data, 3))
			.setAttribute(
				"printSample",
				new T.BufferAttribute(new Float32Array(data.length), 3),
			);
	const lines = new T.LineSegments(path(paths), ink(false));
	const points = new T.Points(path(dots), ink(true));
	let current = "";
	function setPrint(code: string) {
		if (current === code) return;
		current = code;
		const print = decodePrint(code);
		const c = Math.cos(print.turn),
			s = Math.sin(print.turn);
		for (const layer of [lines, points]) {
			const src = layer.geometry.getAttribute("position");
			const dst = layer.geometry.getAttribute("printSample");
			for (let j = 0; j < src.count; j++) {
				const { x, y, z } = printPoint(
					print,
					src.getX(j) * 2 * Math.PI,
					src.getY(j) * 2 * Math.PI,
				);
				dst.setXYZ(j, x * c - y * s, x * s + y * c, z);
			}
			dst.needsUpdate = true;
		}
	}
	lines.frustumCulled = points.frustumCulled = false;
	const group = new T.Group();
	group.add(lines, points);
	return { group, uniforms, setPrint };
}
