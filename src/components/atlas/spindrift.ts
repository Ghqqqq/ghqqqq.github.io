import type * as Three from "three";
import { horizonSample } from "./uplift";

// March down from the top of the inversion layer to the first ridge. A
// continuous optical depth avoids visible steps when looking across a valley.
export function spindrift(
	THREE: typeof Three,
	inputs: Record<string, Three.IUniform>,
	compact: boolean,
) {
	const cells = new Uint8Array(256 * 256);
	let seed = 2417;
	for (let i = 0; i < cells.length; i++) {
		seed = (seed * 16807) % 2147483647;
		cells[i] = seed & 255;
	}
	const noise = new THREE.DataTexture(cells, 256, 256, THREE.RedFormat);
	noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
	noise.minFilter = noise.magFilter = THREE.LinearFilter;
	noise.needsUpdate = true;
	const density = { value: 1 };
	const sheet = new THREE.PlaneGeometry(32, 28)
		.rotateX(-Math.PI / 2)
		.translate(0, 2.67, 0);
	const material = new THREE.ShaderMaterial({
		transparent: true,
		depthWrite: false,
		uniforms: {
			horizon: inputs.horizon,
			datum: inputs.datum,
			uplift: inputs.uplift,
			clock: inputs.clock,
			weather: { value: noise },
			density,
			fog: { value: 0 },
		},
		vertexShader: `
			varying vec3 at;
			void main() {
				at = position;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(at,1.);
			}`,
		fragmentShader: `
			${horizonSample}
			varying vec3 at;
			uniform sampler2D weather;
			uniform float clock, density, fog;
			float curl(vec2 p){
				vec2 f = fract(p);
				return texture2D(weather,(floor(p)+f*f*(3.-2.*f)+.5)/256.).r;
			}
			void main() {
				vec3 ray=normalize(at-cameraPosition);
				const int samples=${compact ? 8 : 12};
				float stepSize=2.24/(max(.29,-ray.y)*float(samples));
				float sum=0.,light=0.;
				vec3 p=at+ray*stepSize*.5;
				for(int i=0;i<samples;i++,p+=ray*stepSize){
					float bed=heightAt(p.xz);
					float gap=p.y-bed;
					if(gap<0.)break;
					if(bed<.39) continue;
					vec2 flow=p.xz-vec2(.265,-.077)*clock;
					vec2 q=flow*vec2(.78,1.24)+p.y*vec2(.56,.73);
					q.y+=curl(flow*.39+clock*.021)*2.44;
					float vapor=.52*curl(q)+.28*curl(q*2.13-clock*.044)
						+.14*curl(q*4.31+clock*.055)+.06*curl(q*9.);
					float depth=smoothstep(.43-.125*fog,.78-.079*fog,vapor)
						*smoothstep(.39,.87,bed)*smoothstep(.0,.24,gap)
						*(1.-smoothstep(.27,1.06+.44*fog,gap))
						*(1.-smoothstep(1.3+.4*fog,2.64,p.y));
					sum+=depth;
					light+=depth*(vapor*.75+p.y*.135);
				}
				if(sum<.001)discard;
				vec3 sky = mix(vec3(.08,.23,.52),vec3(.74,.916,1.),light/sum);
				gl_FragColor=vec4(sky,1.-exp(-sum*stepSize*density));
				#include <colorspace_fragment>
			}`,
	});
	const cloud = new THREE.Mesh(sheet, material);
	cloud.renderOrder = 1;
	return {
		cloud,
		update(visibility: number, fog: number, rain: number, snow: number) {
			cloud.visible = visibility > 0.001;
			material.uniforms.fog.value = fog;
			density.value =
				visibility * (0.39 + fog * 1.1 + rain * 0.21 + snow * 0.11);
		},
		dispose() {
			noise.dispose();
		},
	};
}
