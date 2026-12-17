import * as T from "three";
import type { Pose } from "./board";

// Each articulated sleeve spans two edge midpoints. The shared tangent
// at each joint keeps the cross sections sealed through a 90-degree turn.
export function segments(max: number, height: number, atlas: boolean) {
	const rows = 15,
		sides = 16;
	const count = (max * rows + 1) * (sides + 1);
	const center = new Float32Array(count * 3);
	const uv = new Float32Array(count * 2);
	const indices: number[] = [];
	const sweep = Array.from({ length: sides + 1 }, (_, k) => {
		const theta = (k / sides - 0.5) * Math.PI;
		return { across: Math.sin(theta), up: Math.cos(theta) };
	});
	for (let j = 0; j <= rows * max; j++) {
		for (let k = 0; k <= sides; k++) {
			const a = j * (sides + 1) + k;
			uv[a * 2] = j / rows;
			uv[a * 2 + 1] = sweep[k].across;
			if (k < sides && j < rows * max)
				indices.push(
					a,
					a + 1,
					a + sides + 1,
					a + 1,
					a + sides + 2,
					a + sides + 1,
				);
		}
	}
	const shape = new T.BufferGeometry();
	const vertices = new T.BufferAttribute(center, 3).setUsage(
		T.DynamicDrawUsage,
	);
	shape.setAttribute("position", vertices);
	shape.setAttribute("uv", new T.BufferAttribute(uv, 2));
	shape.setIndex(indices);
	const material = new T.ShaderMaterial({
		side: T.DoubleSide,
		uniforms: {
			enamel: { value: new T.Color(atlas ? 0xeaff4b : 0xff4d10) },
			tail: { value: new T.Color(atlas ? 0x70d8aa : 0xb92312) },
			metal: { value: new T.Color(atlas ? 0xc6f2ff : 0xffbf73) },
			sections: { value: 1 },
			clock: { value: 0 },
		},
		vertexShader: `
			varying vec2 plate;
			varying vec3 at;
			void main(){
				plate=uv;
				at=position;
				gl_Position=projectionMatrix * modelViewMatrix * vec4(position,1.);
			}`,
		fragmentShader: `
			varying vec2 plate;
			varying vec3 at;
			uniform vec3 enamel, tail, metal;
			uniform float sections,clock;
			void main(){
				vec3 n=normalize(cross(dFdx(at),dFdy(at)));
				float y=plate.y, t=fract(plate.x);
				float edge=abs(y);
				float grain=fract(sin(dot(floor(plate*vec2(90.,76.)),vec2(17.3,32.5)))*784.67);
				float band=1.-smoothstep(.026,.102,abs(t-.126));
				float groove=1.-smoothstep(.042,.079,abs(t-.054));
				float seam=1.-smoothstep(.027,.046,abs(t-.214));
				float pulse=pow(max(0.,cos(plate.x*.6+clock*1.7)),13.);
				float diffuse=.21+.85*max(0.,dot(n,normalize(vec3(-.5,.74,.56))));
				vec3 color=mix(enamel,tail,pow(plate.x/sections,1.5));
				float ridge=1.-smoothstep(.014,.049,abs(edge-.64));
				color*=1.-.26*ridge;
				float pin=1.-smoothstep(.08,.126,length(vec2(t-.586,y*.64)));
				float bead=1.-smoothstep(.053,.083,length(vec2(t-.586,y*.64)));
				color=mix(color,vec3(.012,.016,.018), max(groove,.68*pin));
				float foil=max(max(band,bead),seam*.8);
				color=mix(color,metal,foil);
				float sheen=pow(max(0.,dot(n,normalize(vec3(-.21,.48,.84)))),23.);
				float glint=pow(max(0.,dot(n,normalize(vec3(.23,-.49,.84)))),38.);
				float light=.22+diffuse*(.7+.14*cos(t*4.8-2.4));
				color*=light*(1.-.45*edge*edge)+.055*grain;
				color+=vec3(1.,.85,.69)*(.54*sheen+.21*glint)*(.57+foil);
				color+=metal*(.28*bead+.56*pulse*foil+.19*ridge);
				gl_FragColor=vec4(color,1.);
				#include <colorspace_fragment>
			}`,
	});
	const mesh = new T.Mesh(shape, material);
	mesh.frustumCulled = false;
	let previous: readonly Pose[] | undefined;
	function update(body: Pose[], time: number) {
		material.uniforms.clock.value = time;
		if (
			previous?.length === body.length &&
			body.every((p, i) => p.x === previous![i].x && p.y === previous![i].y)
		)
			return;
		previous = body;
		const end = body.length - 1;
		material.uniforms.sections.value = end;
		shape.setDrawRange(0, end * rows * sides * 6);
		for (let i = 1; i <= end; i++) {
			const a = body[i - 1],
				b = body[i],
				c = body[i + 1] ?? b;
			for (let j = 0; j < rows + Number(i === end); j++) {
				const f = j / rows,
					u = 1 - f;
				const x = b.x + 0.5 * (u * u * (a.x - b.x) + f * f * (c.x - b.x));
				const y = b.y + 0.5 * (u * u * (a.y - b.y) + f * f * (c.y - b.y));
				const dx = u * (a.x - b.x) + f * (b.x - c.x);
				const dy = u * (a.y - b.y) + f * (b.y - c.y);
				const length = Math.max(0.000001, Math.hypot(dx, dy));
				const joint = Math.min(1, Math.min(f, u) * 6);
				const taper = Math.min(1, Math.sqrt(Math.max(0, (end - i + u) * 0.45)));
				const r =
					(0.338 + 0.067 * joint + 0.017 * Math.sin(Math.PI * f)) * taper;
				for (let k = 0; k <= sides; k++) {
					const { across, up } = sweep[k];
					const s = (r * across) / length;
					vertices.setXYZ(
						((i - 1) * rows + j) * (sides + 1) + k,
						x + dy * s,
						height - y + dx * s,
						0.35 + r * 0.82 * up,
					);
				}
			}
		}
		vertices.clearUpdateRanges();
		vertices.addUpdateRange(0, (end * rows + 1) * (sides + 1) * 3);
		vertices.needsUpdate = true;
	}
	return { mesh, update };
}
