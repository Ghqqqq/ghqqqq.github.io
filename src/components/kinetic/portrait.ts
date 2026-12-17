import * as T from "three";
import { createRenderer } from "../renderer";
import { robin } from "./robin";
import {
	attentionDelay,
	blink,
	facing,
	greeting,
	headTilt,
	repose,
	startle,
} from "./robin-motion";

export async function startPortrait(
	dialog: HTMLDialogElement,
	logo: HTMLButtonElement,
) {
	const stage = dialog.querySelector<HTMLElement>(".robin-stage")!;
	const star = dialog.querySelector<HTMLButtonElement>("[data-robin-star]")!;
	const device = createRenderer(T.WebGLRenderer, true);
	if (!device) return;
	const renderer = device;
	const canvas = renderer.domElement;
	const game = document.querySelector<HTMLDialogElement>("#snake-board-wrap");
	canvas.setAttribute("aria-hidden", "true");
	const model = await robin(
		logo.querySelector("img")!.src,
		matchMedia("(max-width:860px)").matches,
	);
	const { group, pose } = model;
	const camera = new T.OrthographicCamera(-150, 150, 150, -150, 1, 800);
	camera.position.z = 440;
	const scene = new T.Scene();
	scene.add(group);
	const look = new T.Vector2(),
		aim = new T.Vector2(),
		cue = new T.Vector2(),
		head = new T.Vector2();
	const angles = new T.Euler(0, 0, 0, "YXZ"),
		matrix = new T.Matrix4();
	const starCenter = new T.Vector3();
	const hitCenter = new T.Vector2(-100, -100);
	const delayed = attentionDelay();
	const lastHead = new T.Vector2();
	let surprised = -10,
		greeted = -10,
		lastDistance = 0,
		lastSample = -1000;
	let stillReset = 0;
	let paused = document.documentElement.hasAttribute("data-paused");
	let inView = true;
	let lost = false;
	let previous = 0,
		frame = 0,
		elapsed = 0,
		tilt = 0,
		proximity = 0,
		rest = 0,
		lastInput = 0,
		lastGlance = -10,
		lastMovement = -10;
	let drag: { id: number; x: number; y: number; star: boolean } | undefined;
	const on = new AbortController();
	const options = { signal: on.signal };

	function redraw() {
		if (!frame && !document.hidden && !game?.open)
			frame = requestAnimationFrame(draw);
	}
	function wake() {
		lastInput = elapsed;
	}
	function center() {
		look.set(0, 0);
		proximity = rest = 0;
		lastGlance = -10;
		wake();
		drag = undefined;
		redraw();
	}
	function draw(now: number) {
		frame = 0;
		if (lost || document.hidden || game?.open || (!inView && !dialog.open))
			return;
		const dt = Math.min(0.1, (now - previous) * 0.001);
		const blinking = blink(elapsed) > 0;
		if (!paused && !drag && !dialog.open && !blinking && dt < 0.061) {
			redraw();
			return;
		}
		previous = now;
		if (!paused) elapsed += dt;
		if (!drag && elapsed - lastMovement > 2.6) {
			look.set(0, 0);
			proximity = 0;
		}
		const age = elapsed - lastGlance;
		const attention =
			T.MathUtils.smoothstep(age, 0, 0.12) *
			(1 - T.MathUtils.smoothstep(age, 0.76, 1.34));
		const sleepy = paused || dialog.open ? 0 : repose(elapsed - lastInput);
		rest += (sleepy - rest) * (1 - Math.exp(-dt * 16));
		aim.copy(look).lerp(cue, attention * (1 - proximity));
		aim.y += rest * 0.63;
		const idle = paused ? 0 : Math.sin(0.86 * elapsed) * 0.045;
		const mix = paused ? 1 : 1 - Math.exp(-dt * (drag ? 21 : 7.8));
		const response = greeting(elapsed - greeted);
		const recoil = paused ? 0 : startle(elapsed - surprised);
		pose.gaze.value.lerp(aim, paused ? 1 : 1 - Math.exp(-dt * 22));
		const follow = delayed(elapsed, aim.x, aim.y, paused || !!drag);
		lastHead.copy(head);
		// Apply the drag range before damping, so release never snaps to the
		// smaller pointer-follow range in a single frame.
		head.x = T.MathUtils.lerp(head.x, follow.x * (drag ? 1 : 0.66), mix);
		head.y = T.MathUtils.lerp(head.y, follow.y * (drag ? 1 : 0.7), mix);
		pose.inertia.value.lerp(
			lastHead
				.sub(head)
				.multiplyScalar(0.58 / Math.max(0.01, dt))
				.clampLength(0, 2.5),
			paused ? 1 : 1 - Math.exp(-dt * 13),
		);
		tilt = T.MathUtils.lerp(
			tilt,
			paused
				? 0
				: headTilt(elapsed) * (1 - proximity) -
						head.x * 0.61 +
						proximity * 0.78 +
						0.33 * rest,
			mix,
		);
		const turn = facing(
			head.x + idle,
			head.y + response.nod - 0.54 * recoil,
			tilt + response.roll,
		);
		angles.set(turn.pitch, turn.yaw, turn.roll);
		pose.head.value.setFromMatrix4(matrix.makeRotationFromEuler(angles));
		pose.lid.value = paused
			? 0
			: Math.max(rest, elapsed - greeted < 0.77 ? 0 : blink(elapsed));
		pose.wink.value = response.wink;
		pose.shine.value = response.shine;
		pose.sway.value = paused
			? 0
			: 1.7 * Math.sin(elapsed * 2.1) + 6 * (aim.x - head.x) + response.crest;
		pose.breath.value = paused ? 0 : 1.22 * Math.sin(elapsed * 2.1);
		renderer.render(scene, camera);
		if (dialog.open && !drag) {
			model.starCenter(starCenter).project(camera);
			const x = stage.clientWidth * (0.5 + starCenter.x * 0.5);
			const y = stage.clientHeight * (0.5 - starCenter.y * 0.5);
			// Keep the hit target still through sub-pixel breathing and taps.
			if (Math.hypot(hitCenter.x - x, hitCenter.y - y) > 5) {
				hitCenter.set(x, y);
				star.style.left = `${Math.round(x)}px`;
				star.style.top = `${Math.round(y)}px`;
			}
			star.hidden = false;
		}
		if (!canvas.dataset.painted) canvas.dataset.painted = "true";
		if (!paused) redraw();
	}

	// Reuse one canvas, model and animation clock for both portrait sizes.
	function size() {
		const box = dialog.open ? stage : logo;
		const pixels = Math.round(
			box.clientWidth *
				Math.min(3, Math.max(dialog.open ? 1 : 2, devicePixelRatio)),
		);
		if (pixels === 0) return;
		model.detail(dialog.open);
		if (canvas.parentElement !== box) box.append(canvas);
		if (canvas.width !== pixels) delete canvas.dataset.painted;
		if (canvas.width !== pixels) renderer.setSize(pixels, pixels, false);
		group.scale.setScalar(dialog.open ? 1.05 : 1.32);
		group.position.y = dialog.open ? 0 : -21;
		redraw();
	}
	function changeView() {
		greeted = surprised = -10;
		lastSample = -1000;
		star.hidden = true;
		center();
		size();
	}
	function follow(e: PointerEvent) {
		if (!e.isPrimary || game?.open) return;
		if (drag && drag.id === e.pointerId) {
			const scale = stage.clientWidth * 0.28;
			look.set(
				Math.tanh((e.clientX - drag.x) / scale),
				Math.tanh((e.clientY - drag.y) / scale),
			);
		} else {
			if (paused || e.pointerType !== "mouse" || e.buttons) return;
			const rect = (dialog.open ? stage : logo).getBoundingClientRect();
			const dx = e.clientX - rect.left - rect.width / 2,
				dy = e.clientY - rect.top - rect.height * 0.43;
			const distance = Math.hypot(dx, dy);
			const interval = e.timeStamp - lastSample;
			if (
				interval > 0 &&
				interval < 144 &&
				distance < rect.width * 0.52 &&
				(lastDistance - distance) / interval > 1.48 &&
				elapsed - surprised > 1.6
			)
				surprised = elapsed;
			lastDistance = distance;
			lastSample = e.timeStamp;
			const radius = dialog.open
				? rect.width * 0.6
				: Math.max(240, innerWidth * 0.48);
			proximity = dialog.open
				? 0
				: 1 -
					T.MathUtils.smoothstep(
						Math.hypot(dx, dy),
						rect.width * 0.48,
						rect.width * 2.7,
					);
			look.set(Math.tanh(dx / radius), Math.tanh(dy / radius));
		}
		wake();
		lastMovement = elapsed;
		redraw();
	}
	function pause(stop: boolean) {
		paused = stop;
		greeted = surprised = -10;
		center();
	}
	function greet() {
		wake();
		clearTimeout(stillReset);
		greeted = paused ? elapsed - 0.32 : elapsed;
		if (paused)
			stillReset = window.setTimeout(() => {
				greeted = -10;
				redraw();
			}, 480);
		redraw();
	}
	star.addEventListener(
		"click",
		(e) => {
			if (e.detail === 0) greet();
		},
		options,
	);
	stage.addEventListener(
		"pointerdown",
		(e) => {
			if (!e.isPrimary || e.button !== 0) return;
			drag = {
				id: e.pointerId,
				x: e.clientX,
				y: e.clientY,
				star: e.target === star,
			};
			stage.setPointerCapture(e.pointerId);
		},
		options,
	);
	stage.addEventListener(
		"pointerup",
		(e) => {
			if (
				drag?.id === e.pointerId &&
				drag.star &&
				Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 9
			)
				greet();
		},
		options,
	);
	stage.addEventListener("lostpointercapture", center, options);
	window.addEventListener(
		"kinetic:glance",
		(event) => {
			if (paused || drag || dialog.open) return;
			const field = (event as CustomEvent<number>).detail;
			cue.set(0.92, field === -1 ? 0.48 : 0.08 + 0.43 * field);
			lastGlance = elapsed;
			wake();
			redraw();
		},
		options,
	);
	for (const name of ["scroll", "keydown", "pointerdown"])
		window.addEventListener(name, wake, { passive: true, ...options });
	window.addEventListener("pointermove", follow, { passive: true, ...options });
	document.documentElement.addEventListener(
		"pointerleave",
		() => {
			if (!drag) center();
		},
		options,
	);
	window.addEventListener("blur", center, options);
	document.addEventListener("visibilitychange", center, options);
	dialog.addEventListener("toggle", changeView, options);
	game?.addEventListener("close", center, options);
	dialog.addEventListener("close", changeView, options);
	dialog.querySelector<HTMLButtonElement>("[data-front]")!.onclick = () => {
		greeted = surprised = -10;
		delayed(0, 0, 0, true);
		elapsed = 0;
		head.setScalar(0);
		tilt = 0;
		center();
	};
	dialog.querySelector<HTMLElement>(".tools")!.hidden = false;
	const resize = new ResizeObserver(size);
	canvas.addEventListener(
		"webglcontextlost",
		(e) => {
			e.preventDefault();
			lost = true;
			star.hidden = true;
			model.dispose();
			delete canvas.dataset.painted;
		},
		options,
	);
	canvas.addEventListener(
		"webglcontextrestored",
		() => {
			lost = false;
			size();
		},
		options,
	);
	const watch = new IntersectionObserver(([entry]) => {
		inView = entry.isIntersecting;
		if (inView) redraw();
	});
	watch.observe(logo);
	resize.observe(logo);
	resize.observe(stage);
	window.addEventListener(
		"pagehide",
		(e) => {
			if (e.persisted) return;
			clearTimeout(stillReset);
			cancelAnimationFrame(frame);
			resize.disconnect();
			watch.disconnect();
			on.abort();
			model.dispose();
			renderer.dispose();
		},
		options,
	);
	size();
	return pause;
}
