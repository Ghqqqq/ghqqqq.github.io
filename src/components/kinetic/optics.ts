import * as T from "three";

// The annular insert is printed in its own UV space. Its height map uses
// the same glyphs as the gold inlay, with no screen-space text overlay.
export function inscribedSeat(venue: string, year: string, key: T.Vector3) {
	const plate = document.createElement("canvas");
	plate.width = plate.height = 512;
	const pen = plate.getContext("2d")!;
	pen.translate(256, 256);
	pen.textAlign = "center";
	pen.textBaseline = "middle";
	pen.fillStyle = "#10141c";
	pen.fillRect(-256, -256, 512, 512);
	for (const r of [162, 243]) {
		pen.strokeStyle = "#dbac76";
		pen.lineWidth = 3;
		pen.beginPath();
		pen.arc(0, 0, r, 0, Math.PI * 2);
		pen.stroke();
	}
	function arc(text: string, top: boolean) {
		const step = Math.min(top ? 0.24 : 0.28, 2.55 / text.length);
		pen.font = "bold 66px monospace";
		for (let i = 0; i < text.length; i++) {
			pen.save();
			pen.rotate((top ? 1 : -1) * step * (i - (text.length - 1) / 2));
			pen.fillStyle = "#ffdfa5";
			pen.fillText(text[i], 0, top ? -199 : 206, 190 * step);
			pen.restore();
		}
	}
	arc(venue, true);
	arc(year, false);
	for (const sign of [-1, 1]) {
		pen.fillStyle = "#ff7747";
		pen.fillRect(sign * 203 - 17, -5, 34, 10);
	}
	const map = new T.CanvasTexture(plate);
	map.anisotropy = 8;
	map.colorSpace = T.SRGBColorSpace;
	const material = new T.MeshStandardMaterial({
		map,
		bumpMap: map,
		bumpScale: -0.0008,
		metalness: 0.32,
		roughness: 0.46,
	});
	material.onBeforeCompile = (shader) => {
		shader.uniforms.keyPosition = { value: key };
		shader.vertexShader = `uniform vec3 keyPosition;
			varying vec2 refracted;
			${shader.vertexShader}`.replace(
			"#include <begin_vertex>",
			`#include <begin_vertex>
			vec3 incident = normalize(keyPosition * mat3(modelMatrix));
			refracted = incident.xy;`,
		);
		shader.fragmentShader = `varying vec2 refracted;
			${shader.fragmentShader}`.replace(
			"#include <opaque_fragment>",
			`
			vec2 radial = (vMapUv - .5) * 2.;
			vec2 focus = radial + .72 * refracted;
			float petal = pow(abs(cos(8.*atan(focus.y,focus.x))), 4.);
			float reflection = exp(-10. * dot(focus,focus));
			outgoingLight = mix(outgoingLight, diffuseColor.rgb, .55);
			outgoingLight += vec3(1.6,.035,.008)*reflection*(.15+.85*petal);
			#include <opaque_fragment>`,
		);
	};
	return material;
}

// Tangent follows the lathe. A shared, mipmapped grain map keeps the fine
// scoring visible through the loupe without sparkling when seen edge-on.
export function latheFinish() {
	const width = 1024,
		height = 512;
	const bytes = new Uint8Array(width * height * 4);
	let seed = 1877;
	const random = () => {
		seed = (seed * 48271) % 2147483647;
		return seed / 2147483647 - 0.5;
	};
	for (let y = 0; y < height; y++) {
		const groove = random();
		const score = random() > 0.465 ? random() : 0;
		for (let x = 0; x < width; x++) {
			const s = (x / width) * Math.PI * 2;
			const trace =
				groove * (0.6 + 0.33 * Math.sin(s * 4 + y)) +
				0.21 * Math.cos(s + y * 27) +
				score * (1 + Math.cos(s + y * 0.113)) +
				random() * 0.1;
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
	grain.anisotropy = 8;
	grain.repeat.set(5, 1);
	grain.needsUpdate = true;

	function brush(color: number, roughness: number, metalness = 0.88) {
		return new T.MeshPhysicalMaterial({
			color,
			roughness,
			metalness,
			anisotropy: 0.56,
			normalMap: grain,
			normalScale: new T.Vector2(0.18, 0.63),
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

export function corundum(key: T.Vector3) {
	const ruby = new T.MeshPhysicalMaterial({
		color: 0x9a0113,
		metalness: 0.25,
		roughness: 0.105,
		ior: 1.76,
		clearcoat: 0.9,
		clearcoatRoughness: 0.055,
	});
	ruby.onBeforeCompile = (shader) => {
		shader.uniforms.softbox = { value: key };
		shader.vertexShader = `uniform vec3 softbox;
			varying vec3 crown, internalRay, keyLocal;
			${shader.vertexShader}`.replace(
			"#include <begin_vertex>",
			`
			#include <begin_vertex>
			crown = position * 10.;
			keyLocal = normalize(softbox * mat3(modelMatrix));
			vec3 eye = normalize((modelViewMatrix * vec4(position,1.)).xyz);
			internalRay = refract(eye, normalize(normalMatrix * normal), .568) * mat3(modelViewMatrix);
		`,
		);
		shader.fragmentShader = `varying vec3 crown, internalRay, keyLocal;
			${shader.fragmentShader}`.replace(
			"#include <emissivemap_fragment>",
			`
			vec3 rayIn = normalize(internalRay);
			vec2 hit = crown.xy + rayIn.xy * (.64 + .43 * crown.z);
			float sector = atan(hit.y,hit.x) * 2.54648;
			float facet = floor(sector + .5) * .392699;
			vec3 wall = vec3(.72 * cos(facet), .72 * sin(facet), -.694);
			vec3 bounce = reflect(rayIn, wall);
			vec3 nextWall = normalize(vec3(-wall.xy + vec2(-wall.y,wall.x)*.17, wall.z));
			vec3 second = reflect(bounce, nextWall);
			// Split the returning light at the crown, one index per channel.
			vec3 keyDir = normalize(vec3(-keyLocal.xy, .22 + .36 * abs(keyLocal.z)));
			vec3 facetNormal = normalize(vec3(-crown.xy*.34,-1.));
			vec3 spectrum = vec3(
				dot(refract(second,facetNormal,1.756),keyDir),
				dot(refract(second,facetNormal,1.764),keyDir),
				dot(refract(second,facetNormal,1.779),keyDir));
			vec3 sparkle = pow(abs(spectrum), vec3(14.));
			float fire = smoothstep(.56, 1., abs(dot(bounce,keyDir)));
			float star = abs(fract(sector + .5) - .5);
			float band = smoothstep(.09,.7,length(hit)) * (1. - smoothstep(.8,1.4,length(hit)));
			float caustic = pow(max(0., dot(normalize(vec3(hit.xy,.15)),keyDir)), 12.);
			float edgeFire = pow(1. - 2.*star, 5.) * band;
			totalEmissiveRadiance += vec3(.062,.001,.006) + vec3(.75,.012,.005) *
				(.08 + 2.47 * fire + .38 * star + .38 * band) + vec3(2.2,.92,.56) * pow(fire,8.) * star
				+ vec3(2.7,.87,.49)*sparkle + vec3(3.4,.48,.074) * caustic * (.35 + edgeFire);
		`,
		);
	};
	return ruby;
}
