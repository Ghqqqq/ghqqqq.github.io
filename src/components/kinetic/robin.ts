import * as T from "three";

// Model in the portrait's 256 px coordinate system. An orthographic front
// view preserves the original landmarks; z measures distance towards the eye.
const xyz = (x: number, y: number, z: number) =>
	new T.Vector3(x - 128, 140 - y, z);
const tau = 2 * Math.PI;
const { lerp, smoothstep } = T.MathUtils;
// y, left, right, forehead / breast depth, nape depth
const profile = [
	[37, 136.9, 137.1, 0.1, 0.1],
	[38, 124, 149, 14, 15],
	[40, 113, 164, 23, 24],
	[48, 97, 179, 43, 41],
	[56, 87, 191, 53, 54],
	[68, 78, 202, 65, 66],
	[84, 72, 210, 75, 76],
	[99, 64, 215, 82, 81],
	[117, 55, 223, 86, 86],
	[126, 47, 226, 87, 89],
	[138, 30, 229, 86, 96],
	[148, 20, 232, 84, 102],
	[165, 10, 235, 83, 108],
	[182, 8, 238, 88, 111],
	[202, 15, 236, 96, 109],
	[221, 29, 225, 94, 98],
	[239, 49, 208, 79, 82],
	[252, 72, 189, 61, 63],
	[262, 95, 165, 37, 38],
	[266, 115, 145, 17, 17],
	[267, 129.9, 130.1, 0.1, 0.1],
];

function section(y: number) {
	let i = 0;
	while (i < profile.length - 2 && profile[i + 1][0] < y) i++;
	const a = profile[i],
		b = profile[i + 1],
		before = profile[Math.max(i - 1, 0)],
		after = profile[Math.min(i + 2, profile.length - 1)];
	const span = b[0] - a[0],
		t = T.MathUtils.clamp((y - a[0]) / span, 0, 1);
	const at = (k: number) => {
		const da = (b[k] - before[k]) / (b[0] - before[0]);
		const db = (after[k] - a[k]) / (after[0] - a[0]);
		return (
			lerp(a[k], b[k], t * t * (3 - 2 * t)) +
			t * (1 - t) * span * ((1 - t) * da - t * db)
		);
	};
	return { left: at(1), right: at(2), front: at(3), back: at(4) };
}

function skinZ(x: number, y: number) {
	const { left, right, front } = section(y);
	const fx = (2 * (x - left)) / (right - left) - 1;
	return front * Math.sqrt(Math.max(0, 1 - fx * fx));
}

// Closed rings sampled along the crown, bill, and crest. The wrap shares
// vertices to keep the normals continuous all the way round the back.
function loft(
	rows: number,
	sides: number,
	sample: (v: number, a: number) => T.Vector3,
) {
	const positions = [],
		indices = [];
	for (let j = 0; j <= rows; j++) {
		for (let i = 0; i < sides; i++) {
			const p = sample(j / rows, (tau * i) / sides);
			positions.push(p.x, p.y, p.z);
			if (j === rows) continue;
			const a = j * sides + i,
				b = j * sides + ((i + 1) % sides);
			indices.push(a, a + sides, b, b, a + sides, b + sides);
		}
	}
	const geom = new T.BufferGeometry();
	geom.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
	geom.setIndex(indices);
	geom.computeVertexNormals();
	return geom;
}

function body(rows: number, sides: number) {
	let current = -1,
		s = section(37);
	return loft(rows, sides, (t, a) => {
		const y = 37 + 230 * (1 - Math.cos(Math.PI * t)) * 0.5;
		if (current !== t) {
			s = section(y);
			current = t;
		}
		const side = Math.sin(a),
			front = Math.cos(a);
		const fluff =
			(0.51 * Math.sin(19 * a + y * 0.21) +
				0.36 * Math.sin(27 * a - y * 0.24) +
				0.22 * Math.cos(61 * a + y * 0.09)) *
			smoothstep(y, 60, 180) *
			(1 - smoothstep(y, 240, 266));
		const x = lerp(s.left, s.right, 0.5 + 0.5 * side) + side * fluff;
		return xyz(x, y, front * ((front >= 0 ? s.front : s.back) + fluff));
	});
}

function bill() {
	// The bill is tilted to the left, with a narrow upper ridge and a flatter
	// lower mandible. The base intersects the front of the head.
	return loft(54, 96, (u, a) => {
		const c = Math.cos(a),
			s = Math.sin(a);
		const pointX = 101,
			pointY = 168;
		const endX = 119 + (s > 0 ? 54 : 40) * s;
		const endY =
			142 + 8 * s - (c > 0 ? 20 * (1 - Math.abs(s)) ** 1.65 : 10 * c);
		const side = 1 - (1 - u) ** (s > 0 ? 1.45 : 2.4);
		const x =
			lerp(endX, pointX, lerp(u, side, s * s)) - 0.7 * Math.sin(u * Math.PI);
		const y = lerp(endY, pointY, u);
		const z =
			lerp(skinZ(endX, endY) - 0.85, 123, u) + 6 * Math.sin(u * Math.PI);
		return xyz(x, y, z);
	});
}

// Fine tapered barbs sampled on the body triangles instead of an enlarged
// duplicate shell. Each tuft follows the surface tangent down the cheek.
function feathers(skin: T.BufferGeometry, mobile: boolean) {
	let seed = 837;
	const random = () => {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
		return seed / 4294967296;
	};
	const positions = [],
		normals = [],
		tones = [];
	const cells = skin.getIndex()!,
		vertices = skin.getAttribute("position"),
		normal = skin.getAttribute("normal");
	const root = new T.Vector3(),
		n = new T.Vector3(),
		p = new T.Vector3(),
		side = new T.Vector3();
	const down = new T.Vector3(),
		axis = new T.Vector3(0, -1, 0);
	const count = mobile ? 17000 : 44000;
	for (let i = 0; i < count; i++) {
		const tri = 3 * Math.floor((random() * cells.count) / 3);
		const u = Math.sqrt(random()),
			v = random();
		const weights = [1 - u, u * (1 - v), u * v];
		root.setScalar(0);
		n.setScalar(0);
		for (let k = 0; k < 3; k++) {
			const index = cells.getX(tri + k);
			root.addScaledVector(p.fromBufferAttribute(vertices, index), weights[k]);
			n.addScaledVector(p.fromBufferAttribute(normal, index), weights[k]);
		}
		const x = root.x + 128,
			y = 140 - root.y;
		if (y < 39 || y > 262) continue;
		const face = root.z > 0 && y > 78 && y < 168 && x > 55 && x < 211;
		if (
			face &&
			(Math.hypot(x - 125, y - 91) < 10 ||
				Math.hypot(x - 80 + 0.11 * (y - 110), (y - 110) * 0.52) < 9 ||
				Math.hypot(x - 189 + 0.31 * (y - 128), (y - 128) * 0.62) < 12 ||
				(y > 119 && x > 78 && x < 173))
		)
			continue;
		n.normalize();
		if (n.dot(root) < 0) n.negate();
		side.crossVectors(axis, n).normalize();
		down.crossVectors(n, side);
		const f = smoothstep(y, 62, 177);
		const len = (0.7 + random() * 0.6) * (face ? 1.8 : 2 + 3.7 * f);
		const lift = (0.36 + random() * 0.7) * (face ? 0.56 : 0.8 + f);
		const width = (0.16 + random() * 0.28) * (0.7 + 0.55 * f);
		const value = 0.86 + random() * 0.33;
		for (const sign of [-1, 1, 0]) {
			p.copy(root);
			if (sign) p.addScaledVector(side, width * sign).addScaledVector(n, -0.06);
			else
				p.addScaledVector(down, len)
					.addScaledVector(n, lift)
					.addScaledVector(side, (random() - 0.5) * 1.9);
			positions.push(p.x, p.y, p.z);
			normals.push(n.x, n.y, n.z);
			tones.push(sign ? value * 0.94 : value * 1.08);
		}
	}
	const geometry = new T.BufferGeometry();
	geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
	geometry.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
	geometry.setAttribute("tone", new T.Float32BufferAttribute(tones, 1));
	return geometry;
}

function tuft() {
	const path = new T.CubicBezierCurve3(
		xyz(145, 46, 0),
		xyz(167, 27, -4),
		xyz(152, 1, 6),
		xyz(139, 11, 8),
	);
	return loft(44, 18, (u, a) => {
		const p = path.getPoint(u),
			d = path.getTangent(u);
		const r = 10.3 * (1 - u) ** 1.7 + 0.08;
		return p.add(
			new T.Vector3(
				-d.y * r * Math.sin(a),
				d.x * r * Math.sin(a),
				r * 0.6 * Math.cos(a),
			),
		);
	});
}

function eye(x: number, y: number, w: number, h: number, tilt: number) {
	const local: number[] = [];
	const shape = loft(48, 64, (v, a) => {
		const u = (v - 0.5) * Math.PI;
		const dx = w * Math.sin(a) * Math.cos(u),
			dy = h * Math.sin(u);
		const px = x + dx * Math.cos(tilt) - dy * Math.sin(tilt),
			py = y + dy * Math.cos(tilt) + dx * Math.sin(tilt);
		local.push(dx / w, dy / h, Math.cos(a) * Math.cos(u));
		return xyz(px, py, skinZ(px, py) + 7.4 * Math.cos(a) * Math.cos(u) - 0.55);
	});
	shape.setAttribute("eyePoint", new T.Float32BufferAttribute(local, 3));
	return shape;
}

function foreheadStar() {
	const shape = new T.Shape();
	for (let i = 0; i < 10; i++) {
		const a = Math.PI / 2 - 0.12 + (i * Math.PI) / 5,
			r = i % 2 ? 4.5 : 8.6;
		const x = Math.cos(a) * r,
			y = Math.sin(a) * r;
		if (i === 0) shape.moveTo(x, y);
		else shape.lineTo(x, y);
	}
	shape.closePath();
	const star = new T.ExtrudeGeometry(shape, {
		depth: 0.65,
		bevelThickness: 0.46,
		bevelSize: 0.56,
		bevelSegments: 3,
	});
	const points = star.getAttribute("position");
	for (let i = 0; i < points.count; i++) {
		const x = 125 + points.getX(i),
			y = 91.3 - points.getY(i);
		const p = xyz(x, y, skinZ(x, y) + points.getZ(i) + 0.43);
		points.setXYZ(i, p.x, p.y, p.z);
	}
	star.computeVertexNormals();
	return star;
}

const vertexShader = `
	varying vec3 point, normalEye;
	uniform mat3 head;
	uniform float breath, sway;
	#ifdef EYE
		attribute vec3 eyePoint;
		uniform float lid;
		varying vec2 local;
	#endif
	#ifdef FEATHERS
		attribute float tone;
		varying float shade;
	#endif
	void main(){
		#ifdef FEATHERS
			shade=tone;
		#endif
		point = position;
		#ifdef EYE
			local=eyePoint.xy;
			point.z-=lid*eyePoint.z*5.35;
		#endif
		// Leave the breast planted. Feather roots and skin use the same neck bend.
		float weight = smoothstep(-76.,-19.,position.y);
		vec3 neck=vec3(4.,-6.,0.);
		vec3 p=mix(point,neck+head*(point-neck),weight);
		p.y+=breath*(.36+.64*weight);
		#ifdef CREST
			p.x+=sway*smoothstep(100.,130.,position.y);
		#endif
		normalEye = normalize(normalMatrix * mix(normal,head*normal,weight));
		vec4 eye = modelViewMatrix * vec4(p,1.);
		gl_Position = projectionMatrix * eye;
	}
`;

// Front projection keeps the actual brushwork. Away from the source view,
// continue the crown and bib colors over the unseen surfaces, without ever
// mirroring eyes or other facial features onto the back of the head.
const fragmentShader = `
	uniform sampler2D portrait;
	varying vec3 point, normalEye;
	#ifdef EYE
		varying vec2 local;
		uniform vec2 gaze;
		uniform float lid;
	#endif
	#ifdef FEATHERS
		varying float shade;
	#endif
	float hash(vec2 p){
		vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
		q+=dot(q,q.yzx+33.33);
		return fract((q.x+q.y)*q.z);
	}
	float noise(vec2 p){
		vec2 i=floor(p),f=fract(p);
		f=f*f*(3.-2.*f);
		return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
	}
	void main(){
		vec2 xy=vec2(point.x+128.,140.-point.y);
		vec2 uv=vec2(xy.x,256.-min(xy.y,252.))/256.;
		vec4 paint=texture2D(portrait,uv);
		vec3 n=normalize(normalEye);
		if(n.z<0.) n=-n;
		vec3 light=normalize(vec3(-.45,.66,.76));
		vec3 halfDir=normalize(light+vec3(0.,0.,1.));
		float spec=max(dot(n,halfDir),0.);
		float rim=pow(1.-clamp(n.z,0.,1.),3.);
		float y=xy.y;
		vec3 color=paint.rgb;
		#ifdef PLUMAGE
			vec2 grain=vec2(atan(point.x,point.z)*92.,point.y);
			grain.x+=grain.x*.0012*point.y+noise(grain*.06)*1.8;
			float down=noise(grain*vec2(1.85,.32))-.5;
			float tufts=noise(grain*vec2(.35,.075))-.5;
			float front=smoothstep(-86.,82.,point.z);
			vec3 blue=mix(vec3(.002,.076,.43),vec3(.008,.30,.65),smoothstep(48.,192.,y));
			vec3 bib=mix(vec3(.023,.45,.75),vec3(.25,.79,.91),front);
			vec3 coat=mix(blue,bib,smoothstep(139.,246.,y+point.z*.40+tufts*10.));
			float facing=smoothstep(7.,46.,point.z);
			float pigment=smoothstep(.06,.23,paint.b-paint.r);
			color=mix(coat,paint.rgb,facing*smoothstep(.86,.995,paint.a)*pigment);
			// Cover the two painted irises under the animated eye surfaces.
			vec2 leftEye=xy-vec2(80.5,109.7);
			vec2 rightEye=xy-vec2(189.5,128.5);
			float socket=min(length(vec2(leftEye.x+.11*leftEye.y,leftEye.y)/vec2(7.2,16.4)),
				length(vec2(rightEye.x+.31*rightEye.y,rightEye.y)/vec2(11.1,17.8)));
			color=mix(color,vec3(.007,.146,.446),facing*(1.-smoothstep(.93,1.25,socket)));
			// The separately sculpted bill must uncover feathers when viewed
			// in profile, not the silhouette of the painted bill underneath.
			float root=142.+(xy.x-119.)*.18;
			float chin=smoothstep(root-3.,root+5.,y);
			vec3 chinColor=texture2D(portrait,vec2(uv.x,1.-(174.+.25*(y-168.))/256.)).rgb;
			vec3 crownColor=texture2D(portrait,vec2(clamp(uv.x,.37,.64),1.-(116.+.14*(y-120.))/256.)).rgb;
			float mask=(1.-smoothstep(36.,46.,abs(xy.x-123.)))*smoothstep(119.,129.,y)*(1.-smoothstep(167.,173.,y));
			color=mix(color,mix(crownColor*.78,chinColor,chin),mask*facing);
			color*=.77+.21*n.z+.12*dot(n,light)+.156*down+.075*tufts;
			color+=vec3(.018,.09,.13)*rim;
			vec2 offset=(xy-vec2(117.,155.))/vec2(33.,11.);
			color*=1.-.32*exp(-dot(offset,offset))*front;
			#ifdef FEATHERS
				color*=shade;
			#endif
		#endif
		#ifdef CREST
			color=mix(vec3(.003,.105,.53),paint.rgb,smoothstep(.72,1.,paint.a)*.68);
			color*=.86+.14*dot(n,light);
		#endif
		#ifdef EYE
			// The iris moves inside the eye. Its corneal reflections stay
			// anchored to the key light, independently of the pupil.
			vec2 iris=local-gaze*vec2(.31,.21);
			float radius=length(iris*vec2(1.04,1.12));
			float fiber=noise(vec2(atan(iris.y,iris.x)*17.,radius*3.));
			vec3 irisColor=mix(vec3(.011,.029,.145),vec3(.012,.22,.34),
				smoothstep(.25,.85,-local.y)*(.5+.5*fiber));
			color=mix(irisColor,vec3(.009,.017,.086),1.-smoothstep(.48,.66,radius));
			color=mix(color,vec3(.012,.038,.117),smoothstep(.78,1.,length(local)));
			vec2 spot=(local-vec2(-.24,-.48)+gaze*.06)*vec2(1.,1.68);
			color+=vec3(.16,.61,.8)*exp(-dot(spot,spot)*10.);
			color+=vec3(.8,1.,1.)*(1.-smoothstep(.065,.16,length(spot)));
			color+=vec3(.22,.58,.9)*(1.-smoothstep(.035,.105,length(spot-vec2(.37,-.17))));
			color+=vec3(.08,.32,.64)*pow(spec,46.)*.42;
			color+=vec3(.02,.11,.29)*rim*.21;
			// Curved eyelids travel unequal distances and meet at a shallow arc.
			float arc=.11-.21*(1.-local.x*local.x);
			float upper=mix(-1.08,arc,lid);
			float lower=mix(1.08,arc,lid);
			float edge=min(local.y-upper,lower-local.y);
			float aa=max(.024,fwidth(edge)*.7);
			vec3 eyelid=mix(vec3(.007,.135,.44),vec3(.008,.16,.45),.5+.42*local.y);
			eyelid*=.89+.10*n.z+.15*(noise(xy*vec2(1.7,.31))-.5);
			float featherEdge=1.-smoothstep(.8,1.,abs(local.x));
			eyelid=mix(eyelid,vec3(.005,.024,.09),smoothstep(-.082-aa,-.018,edge)*featherEdge);
			color=mix(eyelid,color,smoothstep(-aa,aa,edge)*(1.-smoothstep(.94,1.,lid)));
		#endif
		#ifdef BILL
			float shadow=smoothstep(.055,.155,color.g);
			color=mix(color,vec3(.026,.031,.11),shadow*.985);
			color*=.84+.24*dot(n,light);
			color+=vec3(.06,.075,.15)*pow(spec,28.);
			float ridge=(xy.x-119.+.4*(xy.y-122.))/4.;
			color+=.022*vec3(.82,1.,1.9)*exp(-ridge*ridge);
			float fold=y-(148.+.043*(xy.x-130.)+.008*pow(abs(xy.x-136.),2.));
			color*=1.-.34*exp(-fold*fold*.55)*smoothstep(104.,125.,xy.x);
			vec2 nostril=(xy-vec2(128.,134.))/vec2(2.55,1.56);
			nostril.y-=.35*nostril.x;
			color*=1.-.52*exp(-dot(nostril,nostril));
		#endif
		#ifdef STAR
			float radial=length(xy-vec2(125.,91.3));
			color=mix(vec3(.94,.46,.06),vec3(1.,.85,.4),n.z*(1.-smoothstep(1.,8.7,radial)));
			color+=vec3(1.,.82,.4)*(.23*pow(spec,14.)+.07*dot(n,light));
			color=mix(color,paint.rgb,.49);
		#endif
		gl_FragColor=vec4(color,1.);
		#include <colorspace_fragment>
	}
`;

export async function robin(url: string, mobile: boolean) {
	const portrait = await new T.TextureLoader().loadAsync(url);
	portrait.colorSpace = T.SRGBColorSpace;
	portrait.anisotropy = 4;
	const group = new T.Group();
	const pose = {
		head: { value: new T.Matrix3() },
		breath: { value: 0 },
		sway: { value: 0 },
		lid: { value: 0 },
		gaze: { value: new T.Vector2() },
	};
	function part(geometry: T.BufferGeometry, name: string) {
		const defines: Record<string, number> = { [name]: 1 };
		if (name === "FEATHERS") defines.PLUMAGE = 1;
		const material = new T.ShaderMaterial({
			uniforms: { portrait: { value: portrait }, ...pose },
			defines,
			vertexShader,
			fragmentShader,
			side: T.DoubleSide,
		});
		const mesh = new T.Mesh(geometry, material);
		mesh.name = name;
		group.add(mesh);
		return mesh;
	}
	const badge = part(body(48, 64), "PLUMAGE");
	part(bill(), "BILL");
	part(tuft(), "CREST");
	part(eye(80.5, 109.7, 7.1, 16.1, 0.11), "EYE");
	part(eye(189.5, 128.5, 10.6, 18, 0.3), "EYE");
	part(foreheadStar(), "STAR");
	// Only allocate the high-resolution plumage when the portrait is opened.
	function detail(expanded: boolean) {
		if (expanded && badge.visible && !group.getObjectByName("FEATHERS")) {
			const skin = body(mobile ? 116 : 180, mobile ? 128 : 208);
			part(skin, "PLUMAGE");
			part(feathers(skin, mobile), "FEATHERS");
		}
		for (const child of group.children) {
			if (child.name === "PLUMAGE" || child.name === "FEATHERS")
				child.visible = child === badge ? !expanded : expanded;
		}
	}
	return {
		group,
		pose,
		detail,
		dispose() {
			for (const mesh of group.children) {
				if (mesh instanceof T.Mesh) {
					mesh.geometry.dispose();
					mesh.material.dispose();
				}
			}
			portrait.dispose();
		},
	};
}
