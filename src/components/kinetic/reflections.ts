import * as T from "three";
import { FeedbackLoop } from "./loop";

// Trace the three annular races and a capsule chain on the winding. Unlike a
// static reflection probe, the image separates when the mechanism opens.
export function reflections(
	scene: T.Scene,
	rings: { spin: T.Group; radius: number }[],
	knot: T.Mesh,
	key: T.DirectionalLight,
	materials: T.MeshStandardMaterial[],
	onChange: () => void,
) {
	const inverse = rings.map(() => new T.Matrix4());
	const radii = rings.map(({ radius }) => radius);
	const loop = new FeedbackLoop().getSpacedPoints(18);
	const centers = loop.map(() => new T.Vector3());
	const matrix = new T.Matrix4();
	const keyRay = new T.Vector3();
	const card = new T.Vector3();
	const contrast = { value: 0 };
	let stopped = false;
	const studio = new T.TextureLoader().load("/lighting/studio.png", () => {
		if (stopped) return studio.dispose();
		contrast.value = 1;
		onChange();
	});
	studio.wrapS = T.RepeatWrapping;
	scene.onBeforeRender = (_renderer, _scene, camera) => {
		rings.forEach(({ spin }, i) => {
			inverse[i]
				.multiplyMatrices(camera.matrixWorldInverse, spin.matrixWorld)
				.invert();
		});
		matrix.multiplyMatrices(camera.matrixWorldInverse, knot.matrixWorld);
		loop.forEach((p, i) => {
			centers[i].copy(p).applyMatrix4(matrix);
		});
		keyRay.copy(key.position).transformDirection(camera.matrixWorldInverse);
		// A tall ribbon reflector on the camera side of the studio.
		card.set(1.45 * key.position.x + 3.1, 0.9 * key.position.y - 3.6, 8.5);
		card.applyMatrix4(camera.matrixWorldInverse);
	};
	for (const material of materials) {
		const base = material.onBeforeCompile.bind(material);
		const id = material.customProgramCacheKey();
		material.customProgramCacheKey = () => `reflection:${id}`;
		material.onBeforeCompile = (shader, renderer) => {
			base(shader, renderer);
			Object.assign(shader.uniforms, {
				races: { value: inverse },
				rimSize: { value: radii },
				curve: { value: centers },
				sunRay: { value: keyRay },
				cardOrigin: { value: card },
				studioFilm: { value: studio },
				studioGain: contrast,
			});
			shader.fragmentShader = `
			uniform mat4 races[3];
			uniform float rimSize[3], studioGain;
			uniform vec3 curve[19], sunRay, cardOrigin;
			uniform sampler2D studioFilm;
			float annulus(vec3 p, vec3 d, float radius, float diffusion) {
				float t = -p.z / (d.z + (d.z >= 0. ? .0001 : -.0001));
				float w = clamp(t * diffusion, .025, .7);
				float delta = abs(length(p.xy + d.xy * t) - radius);
				return (1. - smoothstep(.09, .13+w, delta)) * smoothstep(.09,.22,t) *
					smoothstep(.06,.22,abs(d.z)) / (1. + 3. * w);
			}
			${shader.fragmentShader}`.replace(
				"#include <opaque_fragment>",
				`
				vec3 ray = reflect(-normalize(vViewPosition), normal);
				vec3 pos = -vViewPosition;
				float occluded = 0., silver = 0., contact = 1.;
				for(int i=0; i<3; i++){
					vec3 p = (races[i]*vec4(pos,1.)).xyz;
					if (abs(p.z)<.22 && abs(length(p.xy)-rimSize[i])<.25) continue;
					vec2 gap = max(vec2(abs(length(p.xy)-rimSize[i]),abs(p.z)) - vec2(.116,.15),0.);
					contact *= 1. - .43 * exp(-9. * length(gap));
					silver += annulus(p, mat3(races[i])*ray, rimSize[i], .095);
					occluded += annulus(p, mat3(races[i])*sunRay, rimSize[i], .21);
				}
				float d2 = 1.;
				vec3 toCore = curve[0]-pos;
				for(int i=1; i<19; i++){
					vec3 v = curve[i]-curve[i-1];
					vec3 projected = v - dot(v,ray)*ray;
					float t = clamp(-dot(projected,toCore) / max(dot(projected,projected),.00001),0.,1.);
					vec3 hit = toCore + t*v;
					hit -= ray * max(0.,dot(hit,ray));
					d2 = min(d2,dot(hit,hit));
					toCore += v;
				}
				float winding = 1. - smoothstep(.028,.28,d2);
				vec3 reflected = mix(vec3(.23,.26,.3),vec3(.98,.074,.012),winding);
				float weight = clamp(.46*silver+.34*winding,0.,.55);
				outgoingLight = mix(outgoingLight, reflected * (.28+.72*diffuseColor.rgb), weight);
				vec3 mirrorRay = envMapRotation * (ray * mat3(viewMatrix));
				vec2 uvPanel = vec2(atan(mirrorRay.z,mirrorRay.x)*.15915494+.5,
					asin(clamp(mirrorRay.y,-1.,1.))*.3183099+.5);
				vec3 stops = textureLod(studioFilm,uvPanel,1.4+roughnessFactor*12.).rgb;
				vec3 strip = exp2(5.*stops)-1.;
				outgoingLight += studioGain * strip * (.006 + .073*diffuseColor.rgb) * (1.-weight);
				// Project the mirror ray onto a finite card, so adjacent bevels
				// pick up its edges at different angles as the pointer moves.
				vec2 card = pos.xy - cardOrigin.xy + ray.xy * (cardOrigin.z-pos.z) / max(ray.z,.02);
				card.x += .27 * card.y;
				float diff = .15 + 2.5*roughnessFactor;
				float vertical = (1. - smoothstep(3.4,4.7,abs(card.y))) * smoothstep(.04,.25,ray.z);
				float silk = 1. - smoothstep(.21,.26+diff,abs(card.x));
				float selvage = 1. - smoothstep(.025,.03+.32*diff,abs(card.x-.87));
				outgoingLight += (silk*.8 + selvage*1.65) * vertical * (.08+diffuseColor.rgb)
					* vec3(1.,.94,.83) * (1.-weight);
				outgoingLight *= contact * (1. - .61*clamp(occluded,0.,1.));
				#include <opaque_fragment>
			`,
			);
		};
	}
	return (final: boolean) => {
		if (final) stopped = true;
		studio.dispose();
	};
}
