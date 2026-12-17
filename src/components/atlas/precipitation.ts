import type * as Three from "three";
import { horizonSample } from "./uplift";

// One instanced ribbon per drop or flake. Its flight is seeded in world
// coordinates; changing the camera cannot move the storm with the screen.
export function precipitation(
	THREE: typeof Three,
	inputs: Record<string, Three.IUniform>,
	compact: boolean,
) {
	const material = new THREE.ShaderMaterial({
		transparent: true,
		depthWrite: false,
		side: THREE.DoubleSide,
		forceSinglePass: true,
		uniforms: {
			horizon: inputs.horizon,
			uplift: inputs.uplift,
			datum: inputs.datum,
			weather: inputs.weather,
			clock: inputs.clock,
			weatherBounds: inputs.weatherBounds,
			viewport: { value: new THREE.Vector2() },
			weight: { value: 1 },
		},
		vertexShader: `
			${horizonSample}
			uniform float clock, weight;
			uniform vec2 viewport,weatherBounds;
			uniform vec4 weather;
			attribute vec4 seed;
			varying vec2 local;
			varying float opacity,flake,glint,splash;
			void main(){
				flake=step(.52,seed.w);
				float power=mix(weather.y,weather.z,flake);
				float rand=fract(71.42*seed.w);
				float frequency=mix(1.55,.215,flake)*(.75+.47*rand);
				float phase=fract(seed.z+clock*frequency);
				float age=max(0.,1.-phase/mix(.90,1.,flake));
				splash=(1.-flake)*max(0.,(phase-.9)*10.);
				float gust=sin(clock*.88 + seed.y*.27);
				float root=heightAt(seed.xy);
				float speed=mix(1.5,.74,flake);
				vec2 path=seed.xy-vec2(speed+.27*gust,-.215)*age;
				path.x+=.28*flake*age*sin(11.*phase+seed.x*7.);
				path.y+=.31*flake*age*cos(6.*phase+seed.y*7.);
				float start=6.35 + 1.24*seed.w;
				vec3 at=vec3(path.x, mix(root+.034,start,age)+.061*sin(splash*3.14159), path.y);
				float bed=heightAt(path);
				float clearance=at.y-bed;
				float land=smoothstep(.32,.62,root);
				float mask=land*smoothstep(0.,.25,phase);
				mask*=splash>0. ? (1.-splash)*.85 : smoothstep(0.,.13,clearance);
				mask *= 1.-smoothstep(4.4,7.1,at.y);
				vec4 view=modelViewMatrix*vec4(at,1.);
				vec4 clip=projectionMatrix*view;
				vec2 pixel=.5*(clip.xy/clip.w+1.)*viewport;
				mask*=1.-smoothstep(weatherBounds.x,weatherBounds.y,pixel.y);
				float size=weight*(.52+.81*rand);
				vec3 motion=mat3(modelViewMatrix)*vec3(speed+.27*gust,root-start,-.215);
				vec2 drop=normalize(motion.xy);
				vec2 across=vec2(-drop.y,drop.x);
				local=position.xy;
				vec2 streak=across*local.x*.79 + drop*local.y*(3.7+rand*4.6);
				vec2 offset=mix(streak,local*(1.03+.64*seed.w),flake);
				if(splash>0.)offset=local*vec2(2.6,1.38);
				gl_Position=clip;
				gl_Position.xy+=2.*size*offset*clip.w/viewport;
				opacity=mask*power*mix(.47,.95,flake)*(.41+.59*rand);
				glint=.76+.24*sin(seed.x*36.+clock*2.);
			}`,
		fragmentShader: `
			varying vec2 local;
			varying float opacity,flake,glint,splash;
			void main(){
				float ice=(1.-smoothstep(.18,.98,length(local)))*glint;
				float rain=(1.-abs(local.x))*(1.-smoothstep(.62,1.,abs(local.y)))*(.76+.24*local.y);
				if(splash>0.){
					float ring=abs(length(local)-.25-.72*splash);
					rain=1.-smoothstep(.07,.38,ring);
				}
				gl_FragColor=vec4(mix(vec3(.37,.81,1.),vec3(.92,.984,1.),flake),mix(rain,ice,flake)*opacity);
				#include <colorspace_fragment>
			}`,
	});
	let seed = 9211;
	const sample = () => {
		seed = (seed * 48271) % 2147483647;
		return seed / 2147483647;
	};
	const total = compact ? 1550 : 3250;
	const seeds = new Float32Array(total * 4);
	for (let i = 0; i < total; i++) {
		seeds.set(
			[(sample() - 0.5) * 23, (sample() - 0.5) * 17 - 1.5, sample(), sample()],
			i * 4,
		);
	}
	const geo = new THREE.InstancedBufferGeometry();
	geo.setIndex([0, 1, 2, 2, 1, 3]);
	geo.setAttribute(
		"position",
		new THREE.Float32BufferAttribute(
			[-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0],
			3,
		),
	);
	geo.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds, 4));
	geo.instanceCount = total;
	const mesh = new THREE.Mesh(geo, material);
	mesh.renderOrder = 4;
	mesh.frustumCulled = false;
	return {
		mesh,
		update(width: number, height: number, scale: number) {
			mesh.visible = inputs.weather.value.y + inputs.weather.value.z > 0.002;
			if (!mesh.visible) return;
			material.uniforms.viewport.value.set(width, height);
			material.uniforms.weight.value = scale;
		},
	};
}
