import * as T from "three";

// Tangent follows the lathe. A shared, mipmapped grain map keeps the fine
// scoring visible through the loupe without sparkling when seen edge-on.
export function latheFinish() {
	const width = 256,
		height = 128;
	const bytes = new Uint8Array(width * height * 4);
	let seed = 1877;
	const random = () => {
		seed = (seed * 48271) % 2147483647;
		return seed / 2147483647 - 0.5;
	};
	for (let y = 0; y < height; y++) {
		const groove = random();
		for (let x = 0; x < width; x++) {
			const s = (x / width) * Math.PI * 2;
			const trace =
				groove * (0.6 + 0.33 * Math.sin(s * 4 + y)) +
				0.21 * Math.cos(s + y * 27) +
				random() * 0.08;
			const i = 4 * (y * width + x);
			bytes[i] = 128 + 5 * random();
			bytes[i + 1] = 128 + 86 * trace;
			bytes[i + 2] = 255;
			bytes[i + 3] = 255;
		}
	}
	const grain = new T.DataTexture(bytes, width, height);
	grain.wrapS = grain.wrapT = T.RepeatWrapping;
	grain.minFilter = T.LinearMipmapLinearFilter;
	grain.magFilter = T.LinearFilter;
	grain.generateMipmaps = true;
	grain.anisotropy = 4;
	grain.repeat.set(12, 1);
	grain.needsUpdate = true;

	function brush(color: number, roughness: number, metalness = 0.88) {
		return new T.MeshPhysicalMaterial({
			color,
			roughness,
			metalness,
			anisotropy: 0.44,
			normalMap: grain,
			normalScale: new T.Vector2(0.18, 0.41),
		});
	}
	return { brush, grain };
}

// Bake soft contact around each jewel socket and trunnion. These castings
// stay fixed relative to the lathe marks even when the rings are separated.
export function seatShadows(
	geometry: T.BufferGeometry,
	radius: number,
	count: number,
) {
	const position = geometry.getAttribute("position");
	const tint = new Float32Array(3 * position.count);
	for (let j = 0; j < position.count; j++) {
		const x = position.getX(j),
			y = position.getY(j),
			z = position.getZ(j);
		const v = Math.atan2(y, x);
		const screw = Math.abs(Math.sin(v)) * radius;
		const pin = count
			? (2 * radius * Math.abs(Math.sin((v * count - Math.PI * 0.5) * 0.5))) /
				count
			: radius;
		const level =
			(1 - 0.62 * Math.exp(-17 * screw * screw)) *
			(1 - 0.71 * Math.exp(-29 * pin * pin - 16 * (z - 0.15) ** 2));
		tint.fill(level, j * 3, j * 3 + 3);
	}
	return geometry.setAttribute("color", new T.BufferAttribute(tint, 3));
}

// Two staggered rows of crown facets, a flat table and a stepped girdle.
// The crown refracts the view ray into a virtual, mirrored pavilion below
// the setting. No screen-space transmission pass or extra depth buffer.
export function jewelCut() {
	const sides = 16;
	const positions: number[] = [];
	for (let i = 0; i < sides; i++) {
		function corner(n: number, radius: number, z: number) {
			const a = (n * 2 * Math.PI) / sides;
			return [radius * Math.cos(a), radius * Math.sin(a), z];
		}
		const a = corner(i, 0.057, 0.085),
			b = corner(i + 1, 0.057, 0.085);
		const c = corner(i - 0.5, 0.098, 0.048),
			d = corner(i + 0.5, 0.098, 0.048);
		const e = corner(i - 0.5, 0.093, 0),
			f = corner(i + 0.5, 0.093, 0);
		positions.push(
			0,
			0,
			0.085,
			...a,
			...b,
			...a,
			...c,
			...d,
			...a,
			...d,
			...b,
			...c,
			...e,
			...f,
			...c,
			...f,
			...d,
		);
	}
	const cut = new T.BufferGeometry();
	cut.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
	cut.computeVertexNormals();
	return cut;
}

export function corundum() {
	const ruby = new T.MeshPhysicalMaterial({
		color: 0x9a0113,
		metalness: 0.25,
		roughness: 0.105,
		ior: 1.76,
		clearcoat: 0.9,
		clearcoatRoughness: 0.055,
	});
	ruby.onBeforeCompile = (shader) => {
		shader.vertexShader = `varying vec3 crown, internalRay;
			${shader.vertexShader}`.replace(
			"#include <begin_vertex>",
			`
			#include <begin_vertex>
			crown = position * 10.;
			vec3 eye = normalize((modelViewMatrix * vec4(position,1.)).xyz);
			internalRay = refract(eye, normalize(normalMatrix * normal), .568) * mat3(modelViewMatrix);
		`,
		);
		shader.fragmentShader = `varying vec3 crown, internalRay;
			${shader.fragmentShader}`.replace(
			"#include <emissivemap_fragment>",
			`
			vec3 rayIn = normalize(internalRay);
			vec2 hit = crown.xy + rayIn.xy * (.64 + .43 * crown.z);
			float sector = atan(hit.y,hit.x) * 2.54648;
			float facet = floor(sector + .5) * .392699;
			vec3 wall = vec3(.72 * cos(facet), .72 * sin(facet), -.694);
			vec3 bounce = reflect(rayIn, wall);
			float fire = smoothstep(.56, 1., abs(dot(bounce,vec3(.52,-.8,.3))));
			float star = abs(fract(sector + .5) - .5);
			float band = smoothstep(.09,.7,length(hit)) * (1. - smoothstep(.8,1.4,length(hit)));
			totalEmissiveRadiance += vec3(.16,.001,.006) + vec3(.75,.012,.005) *
				(.14 + 2.42 * fire + .38 * star + .43 * band) + vec3(2.2,.92,.56) * pow(fire,8.) * star;
		`,
		);
	};
	return ruby;
}
