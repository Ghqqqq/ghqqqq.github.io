import type * as Three from "three";

export const coastline = 0.32;
const floor = -1.15;
const extent = [34, 28] as const;

// Intersect the actual triangles (including their diagonals), not a second
// approximation of the height field. Each crossing exposes one vertical face.
export function sectionFaces(
	heights: Float32Array,
	columns: number,
	rows: number,
	level = coastline,
) {
	const vertices: number[] = [];
	const dx = extent[0] / (columns - 1);
	const dz = extent[1] / (rows - 1);
	const edge = (a: number, b: number) => {
		const t = (level - heights[a]) / (heights[b] - heights[a]);
		const x = a % columns;
		const z = Math.floor(a / columns);
		return [
			(x + t * ((b % columns) - x)) * dx - extent[0] / 2,
			(z + t * (Math.floor(b / columns) - z)) * dz - extent[1] / 2,
		];
	};
	function triangle(a: number, b: number, c: number) {
		const ha = heights[a] >= level,
			hb = heights[b] >= level,
			hc = heights[c] >= level;
		if (ha === hb && hb === hc) return;
		// Start with the isolated corner; both remaining edges cross the datum.
		const [i, j, k] = hb === hc ? [a, b, c] : ha === hc ? [b, c, a] : [c, a, b];
		const [x, z] = edge(i, j);
		const [u, v] = edge(i, k);
		if (x === u && z === v) return;
		vertices.push(
			x,
			level,
			z,
			u,
			level,
			v,
			x,
			floor,
			z,
			x,
			floor,
			z,
			u,
			level,
			v,
			u,
			floor,
			v,
		);
	}
	for (let z = 0; z < rows - 1; z++) {
		for (let x = 0; x < columns - 1; x++) {
			const i = z * columns + x;
			triangle(i, i + columns, i + 1);
			triangle(i + columns, i + columns + 1, i + 1);
		}
	}
	return new Float32Array(vertices);
}

// One dial shared by the oblique model and the plan, fixed in world space.
export function createSurveyBase(
	THREE: typeof Three,
	heights: Float32Array,
	columns: number,
	rows: number,
	contourMode: Three.IUniform<number>,
) {
	const group = new THREE.Group();
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute(
		"position",
		new THREE.BufferAttribute(sectionFaces(heights, columns, rows), 3),
	);
	geometry.computeVertexNormals();
	const strata = new THREE.Mesh(
		geometry,
		new THREE.ShaderMaterial({
			side: THREE.DoubleSide,
			uniforms: {
				datum: { value: coastline },
				bottom: { value: floor },
				contourMode,
			},
			vertexShader: `
			varying vec3 at, face;
			void main() {
				at = position;
				face = normal;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
			}`,
			fragmentShader: `
			varying vec3 at, face;
			uniform float datum, bottom, contourMode;
			float band(float v, float w) {
				float aa = max(0.001, fwidth(v));
				return (1.-smoothstep(w, w + aa, abs(v))) * min(1., w*2./aa);
			}
			void main() {
				float h = (at.y - bottom) / (datum - bottom);
				vec3 n = face * sign(dot(face, cameraPosition - at));
				float sun = dot(n, normalize(vec3(-.9, .4, .35))) * .5 + .5;
				float sediment = h + sin(at.x * .9 + at.z * .4 + h) * .048 + sin(at.z * 2.4 - at.x * .25 + h * 2.) * .016;
				float bed = .45 + .35 * sin(sediment * 45.) + .2 * cos(sediment * 82.);
				vec3 color = mix(vec3(.001, .004, .033), vec3(.012,.071,.34), sun * (.24 + .76 * h));
				color += vec3(.022,.105,.24) * (bed * .48 + .36 * smoothstep(.72,.94,h)) * sun;
				float seam = band(sediment-.62, .014) * .34 + band(sediment-.31,.008) * .44;
				color += vec3(.23, .65,.96) * (seam + band(h-.085,.014)*.69 + band(h-.972,.026)*.86) * (.6 + .4*sun);
				color = mix(color, vec3(.05,.13,.48), .38 * contourMode);
				gl_FragColor = vec4(color, 1.);
				#include <colorspace_fragment>
			}`,
		}),
	);
	group.add(strata);

	const mask = new Uint8Array(heights.length);
	for (let i = 0; i < mask.length; i++)
		mask[i] = Math.min(255, Math.max(0, (heights[i] - 0.06) * 530));
	const shadow = new THREE.DataTexture(mask, columns, rows, THREE.RedFormat);
	shadow.generateMipmaps = true;
	shadow.minFilter = THREE.LinearMipmapLinearFilter;
	shadow.magFilter = THREE.LinearFilter;
	shadow.needsUpdate = true;
	const plane = new THREE.PlaneGeometry(38, 38);
	plane.rotateX(-Math.PI / 2);
	const dial = new THREE.Mesh(
		plane,
		new THREE.ShaderMaterial({
			transparent: true,
			depthWrite: false,
			uniforms: { shadow: { value: shadow }, contourMode },
			vertexShader: `
			varying vec2 pos;
			void main() {
				pos = position.xz;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
			}`,
			fragmentShader: `
			varying vec2 pos;
			uniform sampler2D shadow;
			uniform float contourMode;
			float pen(float d, float weight) {
				float w = max(fwidth(d), .0001);
				return 1.-smoothstep(0.,w*weight,abs(d));
			}
			void main() {
				vec2 p = pos + vec2(0.,1.);
				float r = length(p);
				float a = atan(p.y,p.x)/6.2831853;
				vec2 st = pos / vec2(34.,28.) + .5;
				float shade = textureLod(shadow, st, 2.0).r*.6 + textureLod(shadow, st-vec2(.014,.008),4.2).r*.6;
				float grid = max(pen(sin(p.x*1.570796),1.),pen(sin(p.y*1.570796),1.))*.14;
				grid *= 1.-smoothstep(10.,16.,r);
				float ring = pen(r-13.04,1.2)*.5 + pen(r-13.85,.88)*.2;
				float mark = max(pen(sin(a*1130.9734),.8) * smoothstep(13.25,13.33,r)*.55,
					pen(sin(a*113.09734),1.0)*smoothstep(13.01,13.07,r));
				mark *= 1.-smoothstep(13.49,13.56,r);
				float crosshair = max(pen(p.x,1.),pen(p.y,1.)) * smoothstep(12.6,12.9,r) * (1.-smoothstep(14.1,14.2,r));
				float ink = max(grid,max(ring, max(mark,crosshair)) * (.76-.29*contourMode));
				vec3 navy = vec3(.001,.004,.059);
				vec3 steel = vec3(.37,.68,.99);
				gl_FragColor = vec4(mix(navy,steel,ink / max(.001,ink+shade)),max(shade*.94,ink));
				#include <colorspace_fragment>
			}`,
		}),
	);
	dial.position.y = floor - 0.06;
	dial.renderOrder = -2;
	group.add(dial);
	return { group, dispose: () => shadow.dispose() };
}
