import * as T from "three";

// Re-render a narrow frustum into the lens. Scaling a crop of the main canvas
// would enlarge its pixels along with the engravings.
export function loupe(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera) {
	const glass = new T.Scene();
	const plane = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
	const closeUp = new T.PerspectiveCamera();
	const focus = new T.Vector2();
	const size = new T.Vector2();
	const film = new T.WebGLRenderTarget(1, 1, {
		samples: 2,
		type: renderer.extensions.has("EXT_color_buffer_float")
			? T.HalfFloatType
			: T.UnsignedByteType,
	});
	const display = new T.ShaderMaterial({
		transparent: true,
		depthWrite: false,
		depthTest: false,
		uniforms: { sampleImage: { value: film.texture }, ink: { value: 1 } },
		vertexShader: `
			varying vec2 lens;
			void main() {
				lens = uv * 2. - 1.;
				gl_Position = vec4(position.xy, 0., 1.);
			}
		`,
		fragmentShader: `
			uniform sampler2D sampleImage;
			uniform float ink;
			varying vec2 lens;
			void main() {
				float r = length(lens);
				float aa = fwidth(r);
				if (r > 1.) discard;
				float phi = atan(lens.y,lens.x);
				vec2 uv = .5 + .5 * lens * (0.967 + 0.038 * r * r);
				vec4 image = texture2D(sampleImage, uv);
				vec3 base = mix(vec3(.92,.932,.89), vec3(.004,.005,.007),ink);
				vec3 col = image.rgb + base * (1. - image.a);
				float steel = .34 + .33 * cos(5.*phi - 1.45);
				vec3 rim = vec3(.067,.075,.079) + steel * vec3(.94,.85,.78);
				float face = smoothstep(.934-aa,.934+aa,r);
				col = mix(col, vec3(.012),face);
				float cut = pow(abs(cos(36.*phi)),52.);
				col += face * (cut * .8 + .041);
				col = mix(col,rim, smoothstep(.972-aa,.972+aa,r));
				if (lens.y > .93 && abs(lens.x) < .013) col = vec3(1.,.10,.02);
				gl_FragColor = vec4(col, 1.-smoothstep(1.-aa,1.,r));
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}
		`,
	});
	const screen = new T.Mesh(new T.PlaneGeometry(2, 2), display);
	screen.frustumCulled = false;
	glass.add(screen);
	const viewport = new T.Vector4();
	let diameter = 0;
	const bounds = new T.Vector4();
	const zoom = 2.85;
	function render(
		scene: T.Scene,
		dark: boolean,
		touch: boolean,
		scan: (left: number, scale: number) => void,
	) {
		renderer.getSize(size);
		renderer.getViewport(viewport);
		const dpr = renderer.getPixelRatio();
		const pixels = Math.round(diameter * dpr);
		film.setSize(pixels, pixels);
		closeUp.copy(camera);
		const view = camera.view!;
		const region = diameter / zoom;
		closeUp.setViewOffset(
			size.x,
			size.y,
			view.offsetX + focus.x - region / 2,
			view.offsetY + focus.y - region / 2,
			region,
			region,
		);
		display.uniforms.ink.value = Number(dark);
		const x = T.MathUtils.clamp(
			focus.x - diameter / 2,
			bounds.x,
			bounds.z - diameter,
		);
		const above = focus.y - bounds.y > diameter + 24;
		const offset = touch ? (above ? -1 : 1) * (diameter / 2 + 22) : 0;
		const y =
			size.y -
			diameter -
			T.MathUtils.clamp(
				focus.y + offset - diameter / 2,
				bounds.y,
				bounds.w - diameter,
			);
		scan(focus.x - region / 2, zoom);
		renderer.setRenderTarget(film);
		renderer.render(scene, closeUp);
		renderer.setRenderTarget(null);
		renderer.autoClear = false;
		renderer.setViewport(x, y, diameter, diameter);
		renderer.render(glass, plane);
		renderer.setViewport(viewport);
		renderer.autoClear = true;
	}
	return {
		focus,
		render,
		size(
			width: number,
			cx: number,
			cy: number,
			w: number,
			h: number,
			safeTop: number,
			safeBottom: number,
		) {
			diameter = Math.min(283, Math.round(width * (width < 520 ? 0.44 : 0.39)));
			bounds.set(
				Math.max(cx - width / 2, 0),
				Math.max(cy - width / 2, safeTop),
				Math.min(cx + width / 2, w),
				h - safeBottom,
			);
		},
		dispose() {
			screen.geometry.dispose();
			display.dispose();
			film.dispose();
		},
	};
}
