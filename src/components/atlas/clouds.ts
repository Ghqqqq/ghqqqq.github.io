import type * as Three from "three";
import { horizonSample } from "./uplift";

// Each bank is an ellipsoid sampled along the actual camera ray. The same
// centres also project the banks' shadows onto the terrain below.
const banks = [
	[-8.17, 2.9, -2.02, 4.33, 0.98, 2.32],
	[3.67, 3.03, -5.19, 5.14, 1.08, 2.04],
	[8.79, 2.04, 1.06, 3.84, 0.79, 1.74],
	[-0.84, 1.96, 2.41, 3.96, 0.62, 1.44],
	[-4.29, 3.77, -4.86, 3.22, 0.76, 1.27],
	[3.14, 1.47, 4.49, 3.27, 0.51, 1.17],
] as const;

export const weatherLight = `
	uniform vec4 weather;
	uniform vec4 banks[${banks.length}];
	float canopy(vec3 at,vec3 light) {
		if(weather.x<.002)return 1.;
		float shadow = 0.;
		for(int i=0;i<${banks.length};i++){
			vec4 layer=banks[i];
			float gap = layer.y - at.y;
			vec2 v = (at.xz - layer.xz + light.xz * gap/light.y)/layer.w;
			v.y *= 1.48;
			shadow += (1.-smoothstep(.09,1.36,dot(v,v)))*smoothstep(0.,1.48,gap);
		}
		return 1. - weather.x * .51 * clamp(shadow,0.,1.);
	}
`;

export function cloudBanks(
	THREE: typeof Three,
	inputs: Record<string, Three.IUniform>,
	compact: boolean,
) {
	const data = new Uint8Array(64 ** 3);
	let seed = 198;
	for (let i = 0; i < data.length; i++) {
		seed = (seed * 48271) % 2147483647;
		data[i] = seed & 255;
	}
	const volume = new THREE.Data3DTexture(data, 64, 64, 64);
	volume.format = THREE.RedFormat;
	volume.minFilter = volume.magFilter = THREE.LinearFilter;
	volume.wrapR = volume.wrapS = volume.wrapT = THREE.RepeatWrapping;
	volume.needsUpdate = true;
	const centers = banks.map(([x, y, z, r]) => new THREE.Vector4(x, y, z, r));
	const material = new THREE.ShaderMaterial({
		transparent: true,
		depthWrite: false,
		uniforms: {
			volume: { value: volume },
			clock: inputs.clock,
			weather: inputs.weather,
			weatherBounds: inputs.weatherBounds,
			horizon: inputs.horizon,
			uplift: inputs.uplift,
			datum: inputs.datum,
		},
		vertexShader: `
			varying vec3 pos, centre, radius;
			void main(){
				centre=instanceMatrix[3].xyz;
				radius=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
				pos=centre+radius*position;
				gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
			}`,
		fragmentShader: `
			${horizonSample}
			uniform highp sampler3D volume;
			uniform vec4 weather;
			uniform vec2 weatherBounds;
			uniform float clock;
			varying vec3 pos,centre,radius;
			const int steps=${compact ? 8 : 13};
			float billow(vec3 p){
				vec3 sampleAt=(p*vec3(1.16,2.28,1.23)+vec3(-.254,.047,.014)*clock)/64.;
				float n=texture(volume,sampleAt).r;
				n+=.49*texture(volume,sampleAt*2.18+vec3(0.,-.0012*clock,.18)).r;
				n+=.235*texture(volume,sampleAt*4.41).r;
				n+=.124*texture(volume,sampleAt*9.7).r;
				return n-.913;
			}
			void main(){
				float margin=smoothstep(weatherBounds.x,weatherBounds.y,gl_FragCoord.y);
				if(margin>.998)discard;
				vec3 ray=normalize(pos-cameraPosition);
				vec3 ro=(pos-centre)/radius, rd=ray/radius;
				float b=dot(ro,rd);
				float a=dot(rd,rd);
				float d=b*b-a*(dot(ro,ro)-1.);
				if(d<0.)discard;
				float reach=sqrt(d);
				float stride=2.*reach/(a*float(steps));
				float t=(-b-reach)/a + stride*.5;
				float storm=weather.y;
				vec3 bottom=mix(vec3(.115,.225,.569),vec3(.013,.041,.152),storm);
				vec3 top=mix(vec3(.96,.99,1.),vec3(.31,.56,.92),storm);
				vec4 dust=vec4(0.);
				for(int i=0;i<steps;i++,t+=stride) {
					vec3 p=pos+ray*t;
					vec3 q=(p-centre)/radius;
					float noise=billow(p);
					float field=1.-dot(q,q)+noise*1.33-.62 + storm*.14;
					if(field<0.)continue;
					float gap=p.y-heightAt(p.xz);
					if(gap<=0.)break;
					float fall=1.-smoothstep(.47,1.,dot(q,q));
					float density=smoothstep(0.,.52,field) * fall * smoothstep(0.,.52,gap);
					float lighting=smoothstep(-.4,.76,q.y-.23*q.x+.59*noise);
					float aureole=pow(1.-smoothstep(.06,.72,field),2.)*smoothstep(-.3,.72,q.y);
					vec3 color=mix(bottom,top,lighting) + .27*aureole;
					float absorb=1.-exp(-density*stride*1.51);
					dust+=(1.-dust.a)*vec4(color,1.)*absorb;
					if(dust.a>.97)break;
				}
				if(dust.a<.003)discard;
				gl_FragColor=vec4(dust.rgb/dust.a,dust.a*weather.x*(1.-margin)*.89);
				#include <colorspace_fragment>
			}`,
	});
	const banksMesh = new THREE.InstancedMesh(
		new THREE.BoxGeometry(2, 2, 2),
		material,
		banks.length,
	);
	banksMesh.frustumCulled = false;
	banksMesh.renderOrder = 3;
	const transform = new THREE.Matrix4();
	return {
		centers,
		mesh: banksMesh,
		update(time: number, cover: number, rain: number) {
			banksMesh.visible = cover > 0.002;
			if (!banksMesh.visible) return;
			banks.forEach(([x, y, z, rx, ry, rz], i) => {
				const t = time * (0.112 + 0.012 * i) + 1.67 * i;
				const center = centers[i];
				center.set(
					x + Math.sin(t) * 1.37,
					y + Math.sin(0.87 * t) * 0.21 - 0.31 * rain,
					z + 0.62 * Math.cos(t),
					rx * (1 + 0.16 * rain),
				);
				transform.makeScale(
					center.w,
					ry * (1 + rain * 0.35),
					rz * (1 + rain * 0.17),
				);
				transform.setPosition(center.x, center.y, center.z);
				banksMesh.setMatrixAt(i, transform);
			});
			banksMesh.instanceMatrix.needsUpdate = true;
		},
		dispose() {
			banksMesh.dispose();
			volume.dispose();
		},
	};
}
