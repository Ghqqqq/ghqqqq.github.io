import * as T from "three";

export type Station = { ring: number; jewel: number };
type Reference = { id: string; source?: string; year: string };

export function connections(groups: Reference[][]) {
	const lookup = new Map<string, Station>();
	groups.forEach((rows, ring) => {
		rows.forEach(({ id }, jewel) => {
			lookup.set(id, { ring, jewel });
		});
	});
	return groups.flatMap((rows) =>
		rows.flatMap(({ id, source, year }) => {
			const start = source && lookup.get(source);
			const end = lookup.get(id);
			if (!start || !end || source === id) return [];
			const first = groups[start.ring][start.jewel].year;
			return [{ start, end, id, first, year }];
		}),
	);
}

// Screen-facing cross section on a 3D cubic. The depth test lets the
// filament pass behind the bezel even when the user turns the assembly.
export function filament() {
	const positions: number[] = [],
		indices: number[] = [];
	for (let i = 0; i <= 120; i++) {
		positions.push(i / 120, -1, 0, i / 120, 1, 0);
		const j = 2 * i;
		if (i) indices.push(j - 2, j - 1, j, j, j - 1, j + 1);
	}
	const geometry = new T.BufferGeometry();
	geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
	geometry.setIndex(indices);
	const from = new T.Vector3(),
		to = new T.Vector3();
	const uniforms = {
		start: { value: from },
		end: { value: to },
		bow: { value: 0 },
		reveal: { value: 0 },
		tip: { value: 0 },
		dark: { value: 1 },
		wide: { value: 1 },
	};
	const material = new T.ShaderMaterial({
		uniforms,
		transparent: true,
		depthWrite: false,
		side: T.DoubleSide,
		forceSinglePass: true,
		vertexShader: `
			uniform vec3 start, end;
			uniform float bow, wide;
			varying vec2 lane;
			void main() {
				float t = position.x, s = 1.-t;
				vec3 b = mix(start,end,.26), c = mix(start,end,.74);
				b.x = c.x = bow;
				b.z = c.z = max(start.z,end.z) + 1.48;
				vec3 p = s*s*s*start + 3.*s*s*t*b + 3.*s*t*t*c + t*t*t*end;
				vec3 tangent = s*s*(b-start)+2.*s*t*(c-b)+t*t*(end-c);
				vec2 ortho = normalize(vec2(-tangent.y, tangent.x) + vec2(.0001));
				p.xy += ortho * position.y * wide;
				lane = position.xy;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
			}
		`,
		fragmentShader: `
			uniform float reveal, tip, dark;
			varying vec2 lane;
			void main() {
				float tail = tip - lane.x;
				float beam = exp(-1200. * tail*tail);
				float shine = .43*exp(-130.*tail*tail)*step(0.,tail) + beam;
				float d = abs(lane.y);
				float halo = exp(-6.*d*d);
				float core = 1.-smoothstep(.052,.195,d);
				float end = smoothstep(lane.x-.048,lane.x+.008, reveal*1.06);
				float spark = beam * (1.-smoothstep(.08,.52,d));
				vec3 copper = mix(vec3(.72,.049,.011), vec3(1.,.253,.028),dark);
				vec3 ink = mix(copper,vec3(1.,.845,.47),min(1.,dark*(shine+.32*core)));
				float a = max(core,halo*(.24+.18*dark+.55*shine)) + spark;
				gl_FragColor = vec4(ink, min(1.,a)*end);
				#include <colorspace_fragment>
			}
		`,
	});
	const thread = new T.Mesh(geometry, material);
	thread.frustumCulled = false;
	thread.renderOrder = 3;
	thread.visible = false;
	return {
		thread,
		connect(
			a: T.Mesh,
			b: T.Mesh,
			t: number,
			dark: boolean,
			compact: boolean,
			open: number,
		) {
			a.localToWorld(from.set(0, 0, 0.09));
			b.localToWorld(to.set(0, 0, 0.09));
			uniforms.bow.value = T.MathUtils.lerp(
				Math.min(from.x, to.x) - 0.92,
				compact ? -3.01 : -3.28,
				open,
			);
			uniforms.wide.value = compact ? 0.136 : 0.088;
			uniforms.dark.value = Number(dark);
			uniforms.reveal.value = Math.min(t / 0.72, 1);
			uniforms.tip.value = (t % 2.65) / 0.84;
			thread.visible = true;
		},
	};
}
