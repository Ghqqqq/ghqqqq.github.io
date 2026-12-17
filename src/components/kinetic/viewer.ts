import * as T from "three";
import { type BridgeFrame, bridgeEvent } from "../edition-bridge";
import { renderQuality } from "../render-quality";
import { createRenderer } from "../renderer";
import { instrument } from "./instrument";
import { connections, filament } from "./lineage";
import { loupe } from "./loupe";
import { dialSpan, handoffPose, passage } from "./passage";
import { glance } from "./robin-motion";
import {
	advance,
	assembly,
	assemblyDuration,
	insertion,
	ramp,
	ringPose,
} from "./staging";

function firstVisit() {
	const replay =
		new URLSearchParams(location.search).get("view") === "assembly";
	try {
		if (!replay && sessionStorage.getItem("kinetic-assembly")) return false;
		sessionStorage.setItem("kinetic-assembly", "seen");
	} catch {
		// A blocked session store shouldn't block the scene.
	}
	return true;
}

export function startViewer(
	fields: HTMLDetailsElement[],
	choices: HTMLAnchorElement[],
	select: (i: number) => void,
	reduced: MediaQueryList,
	portrait: HTMLDialogElement,
) {
	const host = document.querySelector<HTMLElement>("[data-model]")!;
	const game = document.querySelector<HTMLDialogElement>("#snake-board-wrap");
	const dial = host.querySelector<HTMLElement>(".dial")!;
	const research = document.querySelector<HTMLElement>("#research")!;
	const nav = document.querySelector<HTMLElement>(".top")!;
	const caption = document.querySelector<HTMLElement>("[data-figure]")!;
	const tools = host.parentElement!.querySelector<HTMLElement>(".tools")!;
	const dock = document.querySelector<HTMLElement>(".directions")!;
	const callouts = host.querySelector<HTMLElement>(".callouts")!;
	const peek = host.querySelector<HTMLAnchorElement>(".peek")!;
	const links = Array.from(callouts.querySelectorAll<HTMLAnchorElement>("a"));
	const explode = document.querySelector<HTMLButtonElement>("[data-explode]")!;
	const section = document.querySelector<HTMLButtonElement>("[data-section]")!;
	const magnify = document.querySelector<HTMLButtonElement>("[data-lens]")!;
	const watchButton =
		document.querySelector<HTMLButtonElement>("[data-watch]")!;
	const reset = document.querySelector<HTMLButtonElement>("[data-reset]")!;
	const rows = fields.map((field) =>
		Array.from(field.querySelectorAll<HTMLAnchorElement>("[data-node]")),
	);
	const compact = matchMedia("(max-width:860px)");
	const device = createRenderer(T.WebGLRenderer, true);
	if (!device) return;
	const renderer = device;
	const quality = renderQuality();
	renderer.toneMapping = T.NeutralToneMapping;
	renderer.toneMappingExposure = 0.78;
	const model = instrument(
		rows.map((g, i) => ({
			papers: g.map((row) => ({
				venue: row.querySelector("small")!.textContent!,
				year: row.querySelector(".mono")!.textContent!,
			})),
			label: choices[i].children[1].textContent!,
		})),
		compact.matches,
		renderer.capabilities.maxTextureSize,
		redraw,
	);
	const camera = new T.PerspectiveCamera(30, 1, 0.1, 100);
	const lens = loupe(renderer, camera);
	const origin = new T.Vector2();
	const ray = new T.Raycaster();
	const mouse = new T.Vector2();
	const target = new T.Vector2(),
		rotation = new T.Vector2();
	const look = new T.Vector2(),
		parallax = new T.Vector2();
	const signal = new T.Color(0xfa4618);
	const { rig, knot, rings, scene } = model;
	const edges = connections(
		rows.map((group) =>
			group.map((link) => ({
				id: link.dataset.paperId!,
				year: link.querySelector(".mono")!.textContent!,
				source: link.dataset.sourceId,
			})),
		),
	);
	const thread = filament();
	scene.add(thread.thread);
	const previewMode = new URLSearchParams(location.search).get("view");
	function leavePreview(...names: string[]) {
		const url = new URL(location.href);
		if (names.includes(url.searchParams.get("view") ?? "")) {
			url.searchParams.delete("view");
			history.replaceState(history.state, "", url);
		}
	}
	const lineageButtons =
		document.querySelectorAll<HTMLButtonElement>("[data-trace-paper]");
	type Lineage = (typeof edges)[number];
	let pinned: Lineage | undefined;
	let priorManual: boolean | null = null;
	let priorWire = false;
	const priorRotation = new T.Vector2();
	let lensTarget: T.Object3D | undefined;
	let findJewel = false;
	const lensStart = new T.Vector2();
	let current: Lineage | undefined;
	let threadAge = 0;
	function pinLineage(edge?: Lineage) {
		if (pinned === edge) return;
		if (edge) {
			if (inspecting) inspect(false);
			if (!pinned) priorManual = manual;
			manual = true;
			introTime = assemblyDuration;
		} else {
			manual = priorManual;
			leavePreview("lineage");
		}
		pinned = edge;
		for (const button of lineageButtons)
			button.setAttribute(
				"aria-pressed",
				String(button.dataset.tracePaper === edge?.id),
			);
		redraw();
	}
	for (const button of lineageButtons) {
		const edge = edges.find((link) => link.id === button.dataset.tracePaper);
		if (!edge) continue;
		button.hidden = false;
		button.addEventListener("click", () => {
			if (pinned === edge) return pinLineage();
			pinLineage(edge);
			if (compact.matches || crossing > 0.1)
				(compact.matches ? dial : research).scrollIntoView({
					block: compact.matches ? "center" : "start",
					behavior: paused ? "instant" : "smooth",
				});
		});
	}
	const point = new T.Vector3();
	const viewport = new T.Vector2();
	const transfer = passage();
	let crossing = 0;
	let anchors: T.Vector2[] = [];
	camera.position.z = 18;
	renderer.domElement.setAttribute("aria-hidden", "true");
	host.append(renderer.domElement);
	let time = 0,
		clockTime = Date.now(),
		last = 0,
		frameId = 0,
		unavailable = false,
		visible = true,
		dirty = true;
	let disassembly = 0,
		scroll = 0,
		manual: boolean | null = null,
		paused = document.documentElement.hasAttribute("data-paused");
	let hovered = -1,
		active = -1,
		paper = -1,
		currentLabel = "";
	let inspecting = false,
		clockView = false,
		clockAlignment = 0,
		touching = false,
		wire = false,
		scan = 0,
		left = 0,
		span = 0;
	let introTime =
		!paused &&
		!window.scrollY &&
		!location.hash &&
		firstVisit() &&
		!document.documentElement.dataset.transferring
			? 0
			: assemblyDuration;
	let drag: {
		x: number;
		y: number;
		ax: number;
		ay: number;
		id: number;
		moved: boolean;
	} | null = null;
	const on = new AbortController();
	const options = { signal: on.signal };
	let bridge = 0;
	window.addEventListener(
		bridgeEvent,
		(event) => {
			const frame = (event as CustomEvent<BridgeFrame>).detail;
			bridge = frame.amount;
			const box = host.getBoundingClientRect();
			for (const { nodes } of rings) {
				const pin = nodes[0]?.pin;
				if (!pin) continue;
				point.setFromMatrixPosition(pin.matrixWorld).project(camera);
				frame.pins.push({
					x: box.x + ((point.x + 1) * box.width) / 2,
					y: box.y + ((1 - point.y) * box.height) / 2,
				});
			}
			redraw();
		},
		options,
	);
	function redraw() {
		dirty = true;
		if (
			!frameId &&
			visible &&
			!unavailable &&
			!document.hidden &&
			!game?.open &&
			!portrait.open
		)
			frameId = requestAnimationFrame(draw);
	}
	function syncScroll() {
		if (window.scrollY > 0) introTime = assemblyDuration;
		const position = research.getBoundingClientRect().top;
		const previous = crossing;
		crossing = transfer(
			dial.getBoundingClientRect(),
			compact.matches,
			paused || reduced.matches || unavailable,
		);
		if (previous !== crossing) {
			renderer.domElement.style.opacity = String(
				1 - ramp(crossing, 0.25, 0.43),
			);
			if (crossing > 0.1 && inspecting) inspect(false);
		}
		const next = compact.matches
			? 0
			: T.MathUtils.clamp((1 - position / innerHeight - 0.025) / 0.82, 0, 1);
		if (scroll > 0.5 !== next > 0.5) {
			if (inspecting) inspect(false);
			if (pinned && next <= 0.5) pinLineage();
			manual = null;
		}
		scroll = next;
		if (!peek.hidden) highlight(-1);
		const fade = ramp(scroll, 0, 0.25);
		dock.style.opacity = String(1 - fade);
		dock.style.transform = `translateY(${fade * 24}px)`;
		dock.inert = fade >= 0.99;
		redraw();
	}
	function sampling(dpr: number) {
		if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
		const disk = dial.getBoundingClientRect();
		left = (origin.x - disk.width / 2) * dpr;
		span = disk.width * dpr;
		for (const { trace } of rings) {
			trace.center.value.set(origin.x * dpr, (viewport.y - origin.y) * dpr);
			trace.frame.value.set(
				0,
				0,
				Math.min(viewport.x - origin.x, origin.x) * dpr,
				span * 0.51,
			);
			trace.detail.value = dpr;
			trace.compact.value = Number(compact.matches);
		}
	}
	function size() {
		const { width: w, height: h, x, top } = host.getBoundingClientRect();
		const disk = dial.getBoundingClientRect();
		const cx = disk.left - x + disk.width / 2,
			cy = disk.top - top + disk.height / 2;
		const pixelRatio = quality.resize(w, h, devicePixelRatio);
		if (w !== viewport.x || h !== viewport.y) renderer.setSize(w, h);
		if (cx !== origin.x || cy !== origin.y || disk.width * pixelRatio !== span)
			lens.focus.set(cx + disk.width * 0.13, cy - disk.width * 0.04);
		origin.set(cx, cy);
		lens.size(
			disk.width,
			cx,
			cy,
			w,
			h,
			compact.matches ? 0 : nav.offsetHeight + 4,
			compact.matches ? 42 : dock.offsetHeight + 52,
		);
		viewport.set(w, h);
		anchors = [];
		sampling(pixelRatio);
		camera.fov = T.MathUtils.radToDeg(
			2 * Math.atan((dialSpan * 0.5 * h) / (disk.width * camera.position.z)),
		);
		camera.setViewOffset(w, h, w / 2 - cx, h / 2 - cy, w, h);
		camera.updateProjectionMatrix();
		syncScroll();
	}
	function leaderLines() {
		if (callouts.hidden) return;
		if (!anchors.length) {
			const box = host.getBoundingClientRect();
			anchors = links.map((link) => {
				const { left, bottom } = link.getBoundingClientRect();
				return new T.Vector2(left - box.left, bottom - box.top);
			});
		}
		rings.forEach(({ pivot, radius }, i) => {
			// Pick a point just above the far shoulder. It stays on the same
			// edge as the numbered scale turns past it.
			const angle = compact.matches ? 0.91 : 0.65;
			point
				.set(radius * Math.cos(angle), radius * Math.sin(angle), 0.21)
				.applyMatrix4(pivot.matrixWorld)
				.project(camera);
			const x = anchors[i].x - ((point.x + 1) * viewport.x) / 2;
			const y = anchors[i].y - ((1 - point.y) * viewport.y) / 2;
			links[i].style.setProperty(
				"--leader",
				`${Math.hypot(x, y).toFixed(1)}px`,
			);
			links[i].style.setProperty(
				"--angle",
				`${Math.atan2(y, x).toFixed(4)}rad`,
			);
		});
	}
	function updateToggle(
		button: HTMLButtonElement,
		value: boolean,
		title: string,
	) {
		button.setAttribute("aria-pressed", String(value));
		button.title = title;
		button.setAttribute("aria-label", title);
	}
	function highlight(i: number, index = -1) {
		peek.hidden = true;
		if (i === hovered && paper === index) return;
		if (i >= 0 && i !== hovered && introTime === assemblyDuration) glance(i);
		if (i >= 0 && index >= 0) rings[i].setPrint(rows[i][index].dataset.print!);
		hovered = i;
		paper = index;
		choices.forEach((el, j) => {
			el.classList.toggle("active", i === j);
		});
		redraw();
	}
	function syncField() {
		const next = fields.findIndex((f) => f.open);
		if (active !== -1 && next >= 0 && next !== active) glance(next);
		active = next;
		redraw();
	}
	function hit(event: PointerEvent) {
		const box = host.getBoundingClientRect();
		mouse.set(
			((event.clientX - box.left) / box.width) * 2 - 1,
			1 - ((event.clientY - box.top) / box.height) * 2,
		);
		ray.setFromCamera(mouse, camera);
		const first = ray.intersectObjects(model.pickables, false)[0];
		if (first?.object.userData.paper !== undefined)
			return first.object.userData;
		// Allow a finger-sized near miss on a visible jewel. A nearer ring
		// still occludes any pin behind it.
		let best = event.pointerType === "touch" ? 19 : 10;
		let nearest = first?.object.userData;
		for (const { nodes } of rings) {
			for (const { pin } of nodes) {
				point.setFromMatrixPosition(pin.matrixWorld);
				if (first && point.distanceTo(camera.position) > first.distance + 0.32)
					continue;
				point.project(camera);
				const d = Math.hypot(
					((mouse.x - point.x) * box.width) / 2,
					((mouse.y - point.y) * box.height) / 2,
				);
				if (d < best) {
					best = d;
					nearest = pin.userData;
				}
			}
		}
		return nearest;
	}
	function preview(i: number, j: number, event: PointerEvent) {
		const row = rows[i][j];
		const touch = event.pointerType !== "mouse";
		highlight(i, j);
		peek.href = row.href;
		peek.dataset.print = row.dataset.print;
		peek.querySelector("span")!.textContent = [
			row.querySelector("small")!.textContent,
			row.querySelector(".mono")!.textContent,
		].join(" / ");
		peek.querySelector("strong")!.textContent =
			row.querySelector("strong")!.textContent;
		peek.toggleAttribute("data-touch", touch);
		peek.hidden = false;
		const width = peek.offsetWidth;
		const height = peek.offsetHeight;
		const x = ((1 + mouse.x) * viewport.x) / 2,
			y = ((1 - mouse.y) * viewport.y) / 2;
		const offset = touch ? 32 : 23;
		const limit = span / renderer.getPixelRatio() / 2;
		const low = compact.matches
			? 6
			: Math.max(nav.offsetHeight + 4, origin.y - limit);
		const high = Math.min(
			origin.y + limit,
			viewport.y - (compact.matches ? 45 : dock.offsetHeight + 56),
		);
		const preferred =
			y - height - offset >= low ? y - height - offset : y + offset;
		peek.style.left = `${T.MathUtils.clamp(
			x - width / 2,
			Math.max(8, origin.x - limit),
			Math.min(viewport.x - 8, origin.x + limit) - width,
		)}px`;
		peek.style.top = `${T.MathUtils.clamp(preferred, low, high - height)}px`;
	}
	function draw(now: number) {
		frameId = 0;
		if (
			!visible ||
			unavailable ||
			document.hidden ||
			game?.open ||
			portrait.open ||
			crossing >= 0.43
		)
			return;
		// Keep a smooth opening pass and direct manipulation. Throttle only
		// the slow, continuous motion, including on high-refresh displays.
		const moving =
			introTime < assemblyDuration ||
			Math.abs(clockAlignment - Number(clockView)) > 0.005 ||
			scan !== Number(wire) ||
			Math.abs(disassembly - (manual === null ? scroll : Number(manual))) >
				0.005;
		if (!dirty && now - last < (moving ? 15 : 32)) {
			frameId = requestAnimationFrame(draw);
			return;
		}
		const ratio = quality.sample(now, moving || !!drag, paused && !drag);
		if (ratio !== renderer.getPixelRatio()) sampling(ratio);
		const first = last === 0;
		const dt = first ? 0 : Math.min(0.1, (now - last) / 1000);
		last = now;
		const wasOpening = introTime < assemblyDuration;
		if (!paused && !drag && peek.hidden && !inspecting) {
			time += dt;
			introTime = Math.min(assemblyDuration, introTime + dt);
		}
		if (
			paused ||
			reduced.matches ||
			drag ||
			scroll > 0 ||
			manual !== null ||
			wire ||
			inspecting ||
			!peek.hidden
		)
			introTime = assemblyDuration;
		else if (wasOpening && introTime === assemblyDuration) glance(-1);
		const opening = assembly(introTime);
		const debut = opening.turn;
		const sectionTarget = wire ? 1 : 0;
		const step = paused || reduced.matches ? 1 : dt * 1.24;
		scan = advance(scan, sectionTarget, step);
		const cross = Math.max(
			ramp(scan, 0, 1),
			opening.draft,
			ramp(crossing, 0.02, 0.25),
		);
		const dark = document.documentElement.dataset.theme === "dark";
		model.scan(cross, left, span, dark, opening.weave);
		model.weave.value = opening.weave;
		model.phase.value = time * 0.314;
		const lerp = first || paused || reduced.matches ? 1 : 1 - Math.exp(-dt * 8);
		clockAlignment = T.MathUtils.lerp(clockAlignment, Number(clockView), lerp);
		const amount = manual === null ? scroll : Number(manual);
		disassembly =
			manual === null
				? T.MathUtils.lerp(disassembly, amount, lerp)
				: advance(
						disassembly,
						amount,
						paused || reduced.matches ? 1 : dt / 1.06,
					);
		const compactView = compact.matches;
		const { align, drop } = handoffPose(crossing, compactView);
		const open = T.MathUtils.lerp(
			T.MathUtils.lerp(disassembly, compactView ? 0 : 1, align),
			0.53,
			bridge,
		);
		const relation =
			inspecting || crossing > 0.12 || bridge > 0
				? undefined
				: paper >= 0
					? edges.find(
							({ start, end }) =>
								(start.ring === hovered && start.jewel === paper) ||
								(end.ring === hovered && end.jewel === paper),
						)
					: pinned;
		if (relation !== current) {
			current = relation;
			threadAge = 0;
			caption.toggleAttribute("data-lineage", !!current);
			for (const link of links)
				link.querySelector<HTMLElement>("[data-connection]")!.hidden = true;
			if (current) {
				for (const { ring, jewel } of [current.start, current.end]) {
					const paper = rows[ring][jewel];
					rings[ring].setPrint(paper.dataset.print!);
					const tag =
						links[ring].querySelector<HTMLElement>("[data-connection]")!;
					tag.textContent =
						paper.querySelector("small")!.textContent +
						" " +
						paper.querySelector(".mono")!.textContent;
					tag.hidden = false;
				}
			}
		}
		if (current) threadAge = paused || reduced.matches ? 1.4 : threadAge + dt;
		const field = hovered >= 0 ? hovered : open > 0.5 ? active : -1;
		rotation.lerp(target, drag ? 1 : lerp);
		parallax.lerp(look, lerp);
		if (!paused || first) clockTime = Date.now();
		model.light(parallax.x, parallax.y, opening.sweep, clockTime);
		rig.rotation.set(
			(rotation.y + parallax.y * 0.104) * (1 - open) * (1 - align),
			(rotation.x * (1 - open * 0.8) +
				(0.075 * Math.sin(time * 0.28) + parallax.x * 0.145 + debut * 0.29) *
					(1 - open)) *
				(1 - align),
			(-0.11 + debut * 0.36) * (1 - open) * (1 - align),
		);
		rig.scale.setScalar(
			1.015 - (compactView ? 0.24 : 0.165) * open - debut * 0.086,
		);
		rig.position.set(
			-open * (compactView ? 0.53 : 0.51),
			-0.1 * open - drop,
			0,
		);
		const twist = time * 0.113 - 0.18 - debut * 0.82;
		const dx = -0.25 - twist;
		knot.rotation.set(
			T.MathUtils.lerp(0.14 + 0.2 * Math.sin(0.4 * time), 0.16, align),
			0.28 * Math.sin(0.21 * time) * (1 - align),
			twist + Math.atan2(Math.sin(dx), Math.cos(dx)) * align,
		);
		knot.scale.setScalar(1 - 0.53 * ramp(open, 0.23, 0.92));
		knot.scale.y *= 1 - 0.62 * bridge;
		rig.position.x *= 1 - bridge;
		rig.scale.multiplyScalar(1 + 0.096 * bridge);
		const hideLabels =
			open < 0.79 || inspecting || !peek.hidden || crossing > 0.1;
		if (callouts.hidden !== hideLabels) callouts.hidden = hideLabels;
		if (!callouts.hidden)
			callouts.style.opacity = String(ramp(open, 0.79, 0.95));
		rings.forEach(({ spin, pivot, nodes, scale, trace }, i) => {
			const offset = insertion(i, introTime);
			const pose = ringPose(i, time, open, offset);
			const station =
				current?.start.ring === i
					? current.start
					: current?.end.ring === i
						? current.end
						: undefined;
			const selected = current ? !!station : field === i;
			const jewel = station?.jewel ?? paper;
			links[i].classList.toggle("active", selected);
			trace.clock.value = time;
			pivot.scale.setScalar(1 - 0.7 * ramp(crossing, 0.196, 0.43));
			trace.fade.value = 1 - ramp(crossing, 0.12, 0.31);
			trace.spread.value = ramp(open, 0.28 + i * 0.064, 0.92);
			trace.attention.value = T.MathUtils.lerp(
				trace.attention.value,
				selected ? 1 : 0,
				lerp,
			);
			trace.imprint.value = T.MathUtils.lerp(
				trace.imprint.value,
				selected && jewel >= 0 ? 1 : 0,
				lerp,
			);
			trace.dark.value = Number(dark);
			pivot.position.y =
				pose.height * (1 - ramp(crossing, 0.16, 0.4)) + (1 - i) * 0.3 * offset;
			pivot.position.z = pose.depth + (i - 1) * 2.45 * offset;
			pivot.rotation.set(pose.pitch, pose.yaw, pose.roll);
			const tracking =
				selected &&
				jewel >= 0 &&
				open > 0.5 &&
				(pinned || !dial.matches(":hover"));
			const aim = station
				? station === current?.start
					? -2.16
					: -2.45
				: -Math.PI / 2;
			if (i === 0 && clockAlignment > 0.001) {
				pivot.rotation.x *= 1 - 0.82 * clockAlignment;
				pivot.rotation.y *= 1 - 0.74 * clockAlignment;
			}
			const spinAngle =
				i === 0 && clockView
					? 1.12
					: tracking
						? aim - nodes[jewel].angle
						: pose.turn;
			const delta = spinAngle - spin.rotation.z;
			spin.rotation.z += Math.atan2(Math.sin(delta), Math.cos(delta)) * lerp;
			scale.material.emissive.lerp(selected ? signal : off, lerp);
			scale.material.emissiveIntensity = 0.46;
			nodes.forEach(({ node }, j) => {
				const focus = selected && (jewel < 0 || jewel === j);
				node.scale.setScalar(
					T.MathUtils.lerp(
						node.scale.x,
						focus ? (jewel === j ? 1.84 : 1.19) : 1,
						lerp,
					),
				);
			});
		});
		thread.thread.visible = false;
		if (current) {
			const { start, end } = current;
			thread.connect(
				rings[start.ring].nodes[start.jewel].pin,
				rings[end.ring].nodes[end.jewel].pin,
				threadAge,
				dark,
				compactView,
				open,
			);
		}
		const label = clockView
			? "Escapement"
			: current
				? (innerWidth < 1010 ? "" : "Idea lineage / ") +
					current.first +
					" \u2192 " +
					current.year
				: field < 0
					? "Research gyroscope"
					: choices[field].children[1].textContent!;
		if (label !== currentLabel) {
			caption.textContent = label;
			currentLabel = label;
		}
		const opened = amount > 0.5;
		dial.toggleAttribute("data-open", opened);
		if (explode.getAttribute("aria-pressed") !== String(opened))
			updateToggle(
				explode,
				opened,
				opened ? "Assemble rings" : "Explode assembly",
			);
		renderer.render(scene, camera);
		if (inspecting) {
			if (findJewel) {
				lensTarget = chooseJewel();
				findJewel = false;
			}
			if (lensTarget) {
				point.setFromMatrixPosition(lensTarget.matrixWorld);
				const scale = lensTarget.matrixWorld.getMaxScaleOnAxis();
				const depth = camera.position.z - point.z;
				// Keep the full inscription inside the clear aperture on wide displays.
				lens.fit(
					((clockView ? 0.478 : 0.336) * scale * viewport.y) /
						(2 * depth * Math.tan(T.MathUtils.degToRad(camera.fov / 2))),
				);
				point.project(camera);
				lens.focus.set(
					((point.x + 1) * viewport.x) / 2,
					((1 - point.y) * viewport.y) / 2,
				);
			}
			lens.render(scene, dark, touching, (x, zoom) => {
				model.scan(
					cross,
					(left - x * renderer.getPixelRatio()) * zoom,
					span * zoom,
					dark,
				);
			});
		}
		leaderLines();
		if (!host.classList.contains("ready")) {
			host.classList.add("ready");
			tools.hidden = false;
			watchButton.disabled = false;
		}
		dirty = false;
		if (!paused && !drag) frameId = requestAnimationFrame(draw);
	}
	const off = new T.Color(0);
	function originOfPrint(event: Event) {
		const link = event.currentTarget as HTMLAnchorElement;
		if (crossing > 0.12 || unavailable || !visible) return;
		const i =
			link === peek ? hovered : fields.indexOf(link.closest("details")!);
		const j = link === peek ? paper : Number(link.dataset.node);
		const node = rings[i]?.nodes[j];
		if (!node) return;
		const rect = host.getBoundingClientRect();
		point.setFromMatrixPosition(node.pin.matrixWorld).project(camera);
		const source = (event as CustomEvent<{ x: number; y: number }>).detail;
		source.x = rect.x + (1 + point.x) * rect.width * 0.5;
		source.y = rect.y + (1 - point.y) * rect.height * 0.5;
	}
	peek.addEventListener("kinetic:origin", originOfPrint, options);
	choices.forEach((choice, i) => {
		for (const button of [choice, links[i]]) {
			for (const name of ["focus", "pointerenter"])
				button.addEventListener(name, () => highlight(i), options);
			for (const name of ["blur", "pointerleave"])
				button.addEventListener(name, () => highlight(-1), options);
		}
		links[i].onclick = choice.onclick;
		fields[i].addEventListener("toggle", syncField, options);
		rows[i].forEach((row, j) => {
			row.addEventListener("kinetic:origin", originOfPrint, options);
			for (const name of ["focus", "pointerenter"])
				row.addEventListener(name, () => highlight(i, j), options);
			for (const name of ["blur", "pointerleave"])
				row.addEventListener(name, () => highlight(-1), options);
		});
	});
	explode.onclick = () => {
		const next = !(manual ?? scroll > 0.5);
		if (inspecting) inspect(false);
		pinLineage();
		manual = next;
		redraw();
	};
	function showSection(next: boolean) {
		if (clockView && next) inspect(false);
		wire = next;
		updateToggle(section, wire, wire ? "Show materials" : "Show wireframe");
		redraw();
	}
	section.onclick = () => showSection(!wire);
	function chooseJewel() {
		let best = -Infinity;
		let selected: T.Object3D | undefined;
		const normal = new T.Vector3();
		for (const { nodes } of rings) {
			for (const { pin } of nodes) {
				point.setFromMatrixPosition(pin.matrixWorld).project(camera);
				normal.set(0, 0, 1).transformDirection(pin.matrixWorld);
				const score = normal.z + point.y * 0.43 - Math.abs(point.x) * 0.12;
				if (score <= best || normal.z < 0.06) continue;
				mouse.set(point.x, point.y);
				ray.setFromCamera(mouse, camera);
				const hit = ray.intersectObjects(model.pickables, false)[0];
				if (hit?.object !== pin) continue;
				best = score;
				selected = pin;
			}
		}
		return selected;
	}
	function inspect(next: boolean, clock = false) {
		if (next) pinLineage();
		if (!next) leavePreview("clock", "loupe");
		else if (!clock) leavePreview("clock");
		if (clockView && !clock) {
			manual = priorManual;
			target.copy(priorRotation);
			if (priorWire && !next) {
				clockView = false;
				showSection(true);
			}
		}
		inspecting = next;
		clockView = clock;
		findJewel = next && !clock;
		lensTarget = clock ? model.casework : undefined;
		updateToggle(
			watchButton,
			clock,
			clock ? "Close clock detail" : "Inspect Shanghai clock",
		);
		if (clock) {
			priorManual = manual;
			priorWire = wire;
			priorRotation.copy(target);
			manual = false;
			showSection(false);
			target.set(0, 0);
			look.set(0, 0);
		}
		lens.magnification(
			clock ? (compact.matches ? 5.2 : 4.45) : compact.matches ? 7.3 : 5.9,
		);
		touching = false;
		updateToggle(magnify, next, next ? "Close magnifier" : "Magnify details");
		dial.classList.toggle("inspect", next);
		dial.title = "";
		dial.style.removeProperty("cursor");
		highlight(-1);
		redraw();
	}
	magnify.onclick = () => inspect(!inspecting);
	watchButton.onclick = () => {
		inspect(!clockView, !clockView);
		if (
			clockView &&
			compact.matches &&
			dial.getBoundingClientRect().bottom > innerHeight
		)
			dial.scrollIntoView({
				block: "center",
				behavior: paused ? "instant" : "smooth",
			});
	};
	function moveLens(x: number, y: number) {
		if (clockView) inspect(true);
		findJewel = false;
		lensTarget = undefined;
		const range = (span / renderer.getPixelRatio()) * 0.456;
		lens.focus.set(
			T.MathUtils.clamp(x, origin.x - range, origin.x + range),
			T.MathUtils.clamp(y, origin.y - range, origin.y + range),
		);
		redraw();
	}
	function followPointer(event: PointerEvent) {
		const box = host.getBoundingClientRect();
		moveLens(event.clientX - box.left, event.clientY - box.top);
		touching = event.pointerType === "touch";
	}
	magnify.addEventListener(
		"keydown",
		(event) => {
			if (!inspecting) return;
			const offsets: Record<string, [number, number]> = {
				ArrowLeft: [-1, 0],
				ArrowRight: [1, 0],
				ArrowUp: [0, -1],
				ArrowDown: [0, 1],
			};
			const delta = offsets[event.key];
			if (!delta) return;
			event.preventDefault();
			const stride = (span / renderer.getPixelRatio()) * 0.045;
			moveLens(
				lens.focus.x + stride * delta[0],
				lens.focus.y + stride * delta[1],
			);
		},
		options,
	);
	window.addEventListener(
		"keydown",
		(event) => {
			if (event.key !== "Escape" || portrait.open) return;
			if (pinned) pinLineage();
			if (inspecting) inspect(false);
			if (!peek.hidden) highlight(-1);
		},
		options,
	);
	window.addEventListener(
		"pointerdown",
		(event) => {
			if (
				!peek.hidden &&
				!peek.contains(event.target as Node) &&
				event.target !== dial
			)
				highlight(-1);
		},
		options,
	);
	reset.onclick = () => {
		pinLineage();
		inspect(false);
		manual = null;
		target.set(0, 0);
		look.set(0, 0);
		time = 0;
		lens.focus.copy(origin);
		highlight(-1);
		showSection(false);
		redraw();
	};
	const theme = new MutationObserver(redraw);
	theme.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["data-theme"],
	});
	window.addEventListener(
		"pointermove",
		(event) => {
			if (
				!visible ||
				game?.open ||
				portrait.open ||
				paused ||
				drag ||
				inspecting ||
				!peek.hidden ||
				event.pointerType !== "mouse"
			)
				return;
			look.set(
				(2 * event.clientX) / innerWidth - 1,
				(2 * event.clientY) / innerHeight - 1,
			);
		},
		{ passive: true, ...options },
	);
	document.documentElement.addEventListener(
		"pointerleave",
		() => look.set(0, 0),
		options,
	);
	dial.addEventListener(
		"pointerdown",
		(event) => {
			if (!event.isPrimary || event.button !== 0) return;
			introTime = assemblyDuration;
			redraw();
			if (inspecting) {
				dial.setPointerCapture(event.pointerId);
				if (clockView) {
					lensStart.set(event.clientX, event.clientY);
					return;
				}
				followPointer(event);
				return;
			}
			drag = {
				x: event.clientX,
				y: event.clientY,
				ax: target.x,
				ay: target.y,
				id: event.pointerId,
				moved: false,
			};
			dial.setPointerCapture(event.pointerId);
			dial.classList.add("grab");
		},
		options,
	);
	dial.addEventListener(
		"pointermove",
		(event) => {
			if (inspecting) {
				if (
					clockView &&
					(!dial.hasPointerCapture(event.pointerId) ||
						Math.hypot(
							event.clientX - lensStart.x,
							event.clientY - lensStart.y,
						) < 5)
				)
					return;
				followPointer(event);
				return;
			}
			if (drag && drag.id === event.pointerId) {
				const dx = event.clientX - drag.x,
					dy = event.clientY - drag.y;
				if (Math.hypot(dx, dy) < 5 && !drag.moved) return;
				drag.moved = true;
				target.set(
					T.MathUtils.clamp(drag.ax + dx * 0.007, -0.9, 0.9),
					T.MathUtils.clamp(drag.ay + dy * 0.006, -0.5, 0.5),
				);
				highlight(-1);
				redraw();
			} else if (
				event.pointerType === "mouse" &&
				introTime === assemblyDuration
			) {
				const obj = hit(event);
				dial.style.cursor = obj ? "pointer" : "grab";
				dial.title = obj && obj.field === undefined ? explode.title : "";
				if (obj?.paper !== undefined) preview(obj.field, obj.paper, event);
				else highlight(obj?.field ?? -1);
			}
		},
		options,
	);
	dial.addEventListener(
		"pointerleave",
		(event) => {
			if (event.pointerType === "mouse") highlight(-1);
		},
		options,
	);
	dial.addEventListener(
		"pointerup",
		(event) => {
			if (!drag || drag.id !== event.pointerId || drag.moved) return;
			const obj = hit(event);
			if (obj?.paper !== undefined) {
				if (
					event.pointerType === "mouse" ||
					(!peek.hidden && paper === obj.paper && hovered === obj.field)
				)
					rows[obj.field][obj.paper].click();
				else preview(obj.field, obj.paper, event);
			} else if (!peek.hidden) highlight(-1);
			else if (obj?.field !== undefined) select(obj.field);
			else if (obj) explode.click();
		},
		options,
	);
	dial.addEventListener(
		"lostpointercapture",
		() => {
			drag = null;
			if (!inspecting) touching = false;
			dial.classList.remove("grab");
			dial.style.removeProperty("cursor");
			redraw();
		},
		options,
	);
	const resize = new ResizeObserver(size);
	resize.observe(host);
	resize.observe(dial);
	resize.observe(research);
	// Hiding the labels while a paper is open must not trigger size() and
	// dismiss that same preview. Font loading can change label width once.
	document.fonts.ready.then(() => {
		anchors = [];
		redraw();
	});
	const watch = new IntersectionObserver(
		([entry]) => {
			visible = entry.isIntersecting;
			redraw();
		},
		{ rootMargin: "-62px 0px 0px" },
	);
	watch.observe(dial);
	renderer.domElement.addEventListener(
		"webglcontextlost",
		() => {
			unavailable = true;
			// Detach Three's old GPU handles before it initializes a new context.
			// Geometry and texture sources stay in memory for the next render.
			lens.dispose();
			model.dispose(false);
			syncScroll();
			host.classList.remove("ready");
			watchButton.disabled = true;
			tools.hidden = true;
			highlight(-1);
		},
		options,
	);
	renderer.domElement.addEventListener(
		"webglcontextrestored",
		() => {
			unavailable = false;
			size();
		},
		options,
	);
	window.addEventListener("scroll", syncScroll, { passive: true, ...options });
	document.addEventListener("visibilitychange", redraw, options);
	portrait.addEventListener("close", redraw, options);
	game?.addEventListener("close", redraw, options);
	window.addEventListener(
		"pagehide",
		(event) => {
			if (event.persisted) return;
			on.abort();
			theme.disconnect();
			resize.disconnect();
			watch.disconnect();
			cancelAnimationFrame(frameId);
			lens.dispose();
			model.dispose();
			renderer.dispose();
		},
		options,
	);
	syncField();
	size();
	if (previewMode === "loupe") {
		inspect(true);
	} else if (previewMode === "clock") {
		inspect(true, true);
	} else if (previewMode === "lineage" && edges.length) {
		disassembly = 1;
		pinLineage(edges[0]);
	}
	return (stop: boolean) => {
		paused = stop;
		syncScroll();
	};
}
