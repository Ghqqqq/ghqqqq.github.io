import * as T from "three";

const tau = Math.PI * 2;

// A drafting pass uses the actual machined radii. This keeps the section
// readable at phone scale without drawing the triangles of every small fillet.
export function draftingRing(r: number) {
	const points: number[] = [];
	function vertex(a: number, radius: number, z: number) {
		points.push(radius * Math.cos(a), radius * Math.sin(a), z);
	}
	for (let j = 0; j < 240; j++) {
		const a = (tau * j) / 240;
		for (const z of [-0.15, 0.15]) {
			for (const radius of [r - 0.115, r + 0.115]) {
				vertex(a, radius, z);
				vertex(a + tau / 240, radius, z);
			}
			vertex(a, r + 0.115, z);
			vertex(a, r + (j % 10 ? 0.045 : -0.115), z);
		}
		if (!(j % 5)) {
			vertex(a, r + 0.115, -0.15);
			vertex(a, r + 0.115, 0.15);
		}
	}
	const path = new T.BufferGeometry();
	path.setAttribute("position", new T.Float32BufferAttribute(points, 3));
	return new T.LineSegments(
		path,
		new T.LineBasicMaterial({
			transparent: true,
			opacity: 0.57,
			depthWrite: false,
			color: 0xb4dfed,
		}),
	);
}

// A shared clipping edge sweeps across both passes in screen space; the
// geometry stays pickable at all times, including halfway through a scan.
export function cutaway(
	solid: Set<T.MeshStandardMaterial>,
	drawing: T.LineSegments[],
) {
	const edge = { value: -10 };
	const filamentEdge = { value: -10 };
	const light = { value: -20 };
	for (const material of [
		...solid,
		...drawing.map((line) => line.material as T.LineBasicMaterial),
	]) {
		const previous = material.onBeforeCompile.bind(material);
		const section = material instanceof T.LineBasicMaterial;
		const key = material.customProgramCacheKey();
		material.customProgramCacheKey = () => `cutaway:${key}`;
		material.onBeforeCompile = (shader, renderer) => {
			previous(shader, renderer);
			shader.uniforms.sectionX =
				material === drawing[0].material ? filamentEdge : edge;
			shader.uniforms.sweep = light;
			shader.fragmentShader =
				`uniform float sectionX, sweep;\n${shader.fragmentShader}`
					.replace(
						"#include <clipping_planes_fragment>",
						`
					float dist = gl_FragCoord.x - sectionX;
					if (dist ${section ? ">" : "<"} 0.) discard;
				`,
					)
					.replace(
						"#include <tonemapping_fragment>",
						`
					gl_FragColor.rgb += (1. - smoothstep(0., 5., abs(dist))) * vec3(1.5,0.49,0.17);
					#include <tonemapping_fragment>
				`,
					);
			if (!section) {
				shader.fragmentShader = shader.fragmentShader.replace(
					"#include <opaque_fragment>",
					`
					float spot = abs(vViewPosition.x + .31 * vViewPosition.y - sweep);
					float spec = pow(abs(dot(normal,normalize(vec3(-.4,.74,.52)))), 3.);
					outgoingLight += mix(vec3(1.,.9,.74), diffuseColor.rgb, .62) * (.14 + spec * 3.5) *
						(1. - smoothstep(0., .54, spot) + .18 * (1. - smoothstep(0., 1.42, spot)));
					#include <opaque_fragment>`,
				);
			}
		};
	}
	const scan = (
		amount: number,
		left: number,
		width: number,
		dark: boolean,
		weave = 1,
	) => {
		edge.value = amount >= 1 ? 1e5 : amount <= 0 ? -10 : left + width * amount;
		filamentEdge.value = weave < 1 ? 1e5 : edge.value;
		for (const material of solid) material.visible = amount < 1;
		drawing.forEach((line, index) => {
			line.visible = amount > 0 || (index === 0 && weave < 1);
			const ink = line.material as T.LineBasicMaterial;
			ink.opacity =
				index === 0 ? (weave < 1 ? 0.47 * (1 - weave) : 0.52) : 0.57;
			ink.color.set(
				index === 0 ? (dark ? 0xff6538 : 0xc62b05) : dark ? 0xbdd8ed : 0x0e4670,
			);
		});
	};
	return Object.assign(scan, { light });
}
