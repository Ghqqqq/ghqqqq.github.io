import { bridgePose } from "./bridge-pose";

// Both pages travel to the same survey drawing. Only the direction of time
// changes; a half always runs from the live scene (0) to the plate (1).
type Marker = { x: number; y: number };
export type BridgeFrame = {
	amount: number;
	pins: Marker[];
};
export const bridgeEvent = "edition:align";

export function installBridge(plate: HTMLElement) {
	const root = document.documentElement;
	const drawing = plate.querySelector("svg")!;
	const instrument = plate.dataset.bridge === "kinetic";
	const tracks = [...drawing.querySelectorAll("polyline")].map(
		(path, i, lines) => {
			const profile = [...path.points].map((p) => ({ x: p.x, y: p.y }));
			// Project a turn of the same trefoil as the winding onto the dial.
			const coil = profile.map((_, j) => {
				const a = (j / (profile.length - 1)) * Math.PI * 2;
				const v = (i / lines.length) * Math.PI * 2 + a;
				const r = 68 + 14 * Math.cos(v);
				return {
					x: 450 + r * (Math.sin(a) + 2 * Math.sin(2 * a)),
					y:
						278 -
						0.62 * r * (Math.cos(a) - 2 * Math.cos(2 * a)) +
						28 * Math.sin(3 * a) +
						21 * Math.sin(v),
				};
			});
			return { path, profile, coil };
		},
	);
	const pins = [...drawing.querySelectorAll<SVGGElement>("g[data-peak]")].map(
		(g) => ({
			g,
			x: Number(g.dataset.x),
			y: Number(g.dataset.y),
		}),
	);
	let busy = false;
	let raf = 0;
	let watchdog = 0;
	function paint(t: number) {
		const pose = bridgePose(t, instrument);
		const frame: BridgeFrame = { amount: pose.pivot, pins: [] };
		window.dispatchEvent(new CustomEvent(bridgeEvent, { detail: frame }));
		plate.style.setProperty("--veil", String(pose.mask));
		plate.style.setProperty("--travel", String(pose.travel));
		drawing.style.opacity = String(pose.ink);
		drawing.style.setProperty("--lift", String(pose.lift));
		drawing.style.setProperty("--plate", String(pose.plate));
		if (instrument) {
			for (const { path, profile, coil } of tracks) {
				const k = pose.section;
				path.setAttribute(
					"points",
					profile
						.map(
							({ x, y }, j) =>
								`${(coil[j].x + (x - coil[j].x) * k).toFixed(1)},${(coil[j].y + (y - coil[j].y) * k).toFixed(1)}`,
						)
						.join(" "),
				);
			}
			drawing.style.setProperty("--thread", String(pose.section));
		}
		const rect = drawing.getBoundingClientRect();
		if (!rect.width) return;
		const scale = 900 / rect.width;
		pins.forEach(({ g, x, y }, i) => {
			const mark = frame.pins[i];
			const dx = mark ? (mark.x - rect.x) * scale - x : 0;
			const dy = mark ? (mark.y - rect.y) * scale - y : 0;
			const move = 1 - pose.pin;
			g.setAttribute(
				"transform",
				`translate(${x + dx * move},${y + dy * move - 36 * Math.sin(Math.PI * move)})`,
			);
		});
	}
	function clear() {
		cancelAnimationFrame(raf);
		clearTimeout(watchdog);
		if (busy) paint(0);
		busy = false;
		delete root.dataset.transferring;
	}
	function run(enter: boolean, complete: () => void) {
		busy = true;
		let start = 0;
		function step(now: number) {
			if (!start) start = now;
			const k = Math.min(1, (now - start) / 610);
			paint(enter ? 1 - k : k);
			if (k < 1) raf = requestAnimationFrame(step);
			else complete();
		}
		raf = requestAnimationFrame(step);
	}
	const reduced = matchMedia("(prefers-reduced-motion: reduce)");
	if (root.dataset.transferring === "arrival") {
		watchdog = window.setTimeout(clear, 3000);
		const deadline = performance.now() + 1850;
		function ready() {
			if (!root.hasAttribute("data-transferring")) return;
			const live = document.querySelector(
				"[data-model].ready,[data-scene-ready=true]",
			);
			if (live || performance.now() > deadline) run(true, clear);
			else raf = requestAnimationFrame(ready);
		}
		ready();
	}
	window.addEventListener("pagehide", clear);
	window.addEventListener("pageshow", (event) => {
		if (event.persisted) clear();
	});
	const link = document.querySelector<HTMLAnchorElement>(
		instrument
			? '[data-switch-edition="atlas"]'
			: '[data-switch-edition="kinetic"]',
	);
	function prefetch() {
		if (scrollY > 36 || reduced.matches || !link || link.hash) return;
		const target = instrument
			? `/relief/${innerWidth < 700 ? 430 : 670}.bin`
			: "/lighting/studio.png";
		for (const href of [link.href, target]) {
			const hint = document.createElement("link");
			hint.rel = "prefetch";
			hint.href = href;
			document.head.append(hint);
		}
		link.removeEventListener("pointerenter", prefetch);
		link.removeEventListener("focus", prefetch);
	}
	link?.addEventListener("pointerenter", prefetch);
	link?.addEventListener("focus", prefetch);
	return (event: MouseEvent, link: HTMLAnchorElement) => {
		if (busy) {
			event.preventDefault();
			return;
		}
		if (
			link.hash ||
			scrollY > 36 ||
			reduced.matches ||
			document.hidden ||
			root.hasAttribute("data-paused") ||
			document.querySelector('[data-motion="paused"],dialog[open]') ||
			!document.querySelector("[data-model].ready,[data-scene-ready=true]")
		)
			return;
		const target = link.href;
		try {
			sessionStorage.setItem(
				"edition-crossing",
				JSON.stringify([link.pathname, Date.now()]),
			);
		} catch {
			return;
		}
		event.preventDefault();
		root.dataset.transferring = "departure";
		paint(0);
		const visit = () => {
			cancelAnimationFrame(raf);
			clearTimeout(watchdog);
			watchdog = window.setTimeout(clear, 4000);
			location.assign(target);
		};
		watchdog = window.setTimeout(visit, 1500);
		run(false, visit);
	};
}
