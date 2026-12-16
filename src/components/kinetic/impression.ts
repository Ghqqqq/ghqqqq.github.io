import { ramp } from "./staging";

const ticket = "kinetic-print";
type Impression = {
	path: string;
	time: number;
	x: number;
	y: number;
};

// Preserve normal anchors, browser history and modifier clicks. Carry only
// the last visible point of the jewel (or the archive study) across the load.
export function rememberPrint() {
	document.addEventListener("click", (event) => {
		if (
			event.defaultPrevented ||
			event.button ||
			event.ctrlKey ||
			event.metaKey ||
			event.altKey ||
			event.shiftKey ||
			!(event.target instanceof Element) ||
			document.documentElement.hasAttribute("data-paused")
		)
			return;
		const link = event.target.closest<HTMLAnchorElement>("a[href]");
		if (
			!link ||
			link.target ||
			link.origin !== location.origin ||
			!/^\/kinetic\/publications\/[^/]+\/$/.test(link.pathname)
		)
			return;
		const study = link
			.closest(".year-block")
			?.querySelector(".impression.active");
		const source = (study ?? link).getBoundingClientRect();
		const point: Impression = {
			path: link.pathname,
			time: Date.now(),
			x: source.right - source.width * 0.5,
			y: source.top + source.height * 0.5,
		};
		if (link.matches(".paper, .peek")) {
			link.dispatchEvent(new CustomEvent("kinetic:origin", { detail: point }));
		}
		try {
			sessionStorage.setItem(ticket, JSON.stringify(point));
		} catch {
			/* Storage is optional. */
		}
	});
}

export function takePrint() {
	try {
		const raw = sessionStorage.getItem(ticket);
		if (!raw) return;
		sessionStorage.removeItem(ticket);
		const point: Impression = JSON.parse(raw);
		if (
			point.path === location.pathname &&
			Date.now() - point.time < 5000 &&
			Number.isFinite(point.x) &&
			Number.isFinite(point.y) &&
			!document.documentElement.hasAttribute("data-paused")
		)
			return point;
	} catch {
		/* No cross-page motion without a valid source. */
	}
}

// Keep the unfolding inside the illustration column even on a long title.
// On phones the destination lies below the abstract; start only when seen.
export function unfold(canvas: HTMLCanvasElement, point: Impression) {
	let start = -1,
		dx = 0,
		dy = 0;
	return (now: number, still: boolean) => {
		if (start === -2) return 1;
		if (start === -1 && !still) {
			const r = canvas.getBoundingClientRect();
			if (r.y > innerHeight - Math.min(74, r.height * 0.25) || r.bottom < 0)
				return 0;
			const clamped = (d: number) =>
				Math.sign(d) * Math.min(Math.abs(d), r.width * 0.46);
			dx = clamped(point.x - r.left - r.width * 0.5);
			dy = clamped(point.y - r.top - r.height * 0.5);
			start = now;
		}
		const t = still ? 1 : Math.min(1, (now - start) / 735);
		if (t >= 1) {
			start = -2;
			canvas.style.removeProperty("transform");
			return 1;
		}
		const shrink = (1 - t) ** 3;
		canvas.style.transform = `translate(${dx * shrink}px,${dy * shrink}px) scale(${1 - shrink * 0.968}) rotate(${-38 * shrink}deg)`;
		return ramp(t, 0.04, 0.78);
	};
}
