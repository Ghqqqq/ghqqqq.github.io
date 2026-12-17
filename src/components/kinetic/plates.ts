import { engraving } from "./engravings";
import { takePrint, unfold } from "./impression";

function study(
	canvas: HTMLCanvasElement,
	kind: number,
	from?: ReturnType<typeof takePrint>,
) {
	const ctx = canvas.getContext("2d")!;
	const arrival = from ? unfold(canvas, from) : null;
	let code: string | undefined;
	let small = false;
	let draw: ReturnType<typeof engraving>;
	let t = 0,
		chosen = 0,
		target = 0,
		energy = 0,
		emphasis = 0;
	let pixels = 0,
		ink = "",
		red = "";
	let last = 0;
	function prepare() {
		const width = Math.min(448, canvas.clientWidth);
		const compact = width <= 150;
		if (!draw || small !== compact || code !== canvas.dataset.print) {
			small = compact;
			code = canvas.dataset.print;
			draw = engraving(kind, code, small);
			t = 0;
		}
		const style = getComputedStyle(canvas);
		ink = style.getPropertyValue("--ink").trim();
		red = style.getPropertyValue("--red").trim();
		pixels = Math.round(width * Math.min(3, Math.max(1.7, devicePixelRatio)));
		if (pixels && canvas.width !== pixels)
			canvas.width = canvas.height = pixels;
		last = 0;
	}
	const row = canvas.closest(".notebook section");
	const items = row?.querySelectorAll<HTMLElement>("article, .record") ?? [];
	items.forEach((el, i) => {
		function focus() {
			target =
				kind === 2
					? ((i % 9) / 9) * 2 * Math.PI
					: (i / Math.max(1, items.length - 1) - 0.5) * 2;
			emphasis = 1;
		}
		el.addEventListener("pointerenter", focus);
		el.addEventListener("focusin", focus);
		el.addEventListener("pointerleave", () => {
			emphasis = 0;
		});
		el.addEventListener("focusout", () => {
			emphasis = 0;
		});
	});
	function paint(now: number, still: boolean) {
		if (!pixels) return;
		const gap = Math.min(0.1, (now - last) * 0.001);
		if (!still && last && gap < (small ? 0.064 : 0.04)) return;
		if (!still && last) t += gap;
		last = now;
		if (!still && items.length) {
			if (kind === 1 && !emphasis) {
				let near = Infinity;
				for (const [i, el] of items.entries()) {
					const r = el.getBoundingClientRect();
					const distance = Math.abs(
						(r.top + r.bottom) / 2 - innerHeight * 0.46,
					);
					if (distance < near) {
						near = distance;
						target = (i / Math.max(1, items.length - 1) - 0.5) * 2;
					}
				}
			}
			const follow = 1 - Math.exp(-5 * gap);
			if (kind === 2) {
				if (target !== chosen && energy > 0.08) energy *= 1 - follow;
				else {
					chosen = target;
					energy += (emphasis - energy) * follow;
				}
			} else chosen += (target - chosen) * follow;
		}
		const registration = Number(canvas.dataset.registration ?? 0);
		draw(
			ctx,
			pixels,
			ink,
			red,
			t,
			chosen,
			energy,
			arrival?.(now, still) ?? 1,
			registration,
		);
	}
	return { prepare, paint };
}

export function mountPlates() {
	const plates = Array.from(
		document.querySelectorAll<HTMLCanvasElement>(".plate,.impression"),
	);
	const origin = takePrint();
	if (!plates.length) return;
	const nearby = new Set<HTMLCanvasElement>();
	const visible = new Set<HTMLCanvasElement>();
	const studies = new Map<HTMLCanvasElement, ReturnType<typeof study>>();
	let frame = 0;
	const html = document.documentElement;
	const dialogs = Array.from(document.querySelectorAll("dialog"));
	const covered = () => dialogs.some((dialog) => dialog.open);
	function schedule() {
		if (!frame && !document.hidden && !covered() && visible.size)
			frame = requestAnimationFrame(print);
	}
	function print(now: number) {
		frame = 0;
		if (document.hidden || covered()) return;
		const paused = html.hasAttribute("data-paused");
		for (const plate of visible) studies.get(plate)?.paint(now, paused);
		if (!paused) schedule();
	}
	function refresh(plate: HTMLCanvasElement) {
		if (!visible.has(plate)) return;
		studies.get(plate)?.prepare();
		schedule();
	}
	function update(canvas: HTMLCanvasElement) {
		const isPreview = canvas.classList.contains("impression");
		if (
			nearby.has(canvas) &&
			(!isPreview || canvas.classList.contains("active"))
		) {
			if (!studies.has(canvas))
				studies.set(canvas, study(canvas, plates.indexOf(canvas), origin));
			visible.add(canvas);
			refresh(canvas);
		} else visible.delete(canvas);
	}
	const watch = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				const canvas = entry.target as HTMLCanvasElement;
				if (entry.isIntersecting) nearby.add(canvas);
				else nearby.delete(canvas);
				update(canvas);
			}
		},
		{ rootMargin: "90px" },
	);
	const resize = new ResizeObserver((entries) => {
		for (const entry of entries) refresh(entry.target as HTMLCanvasElement);
	});
	const theme = new MutationObserver(() => visible.forEach(refresh));
	theme.observe(html, { attributeFilter: ["data-theme", "data-paused"] });
	for (const canvas of plates) {
		const block = canvas.closest(".year-block");
		if (block) {
			for (const link of block.querySelectorAll<HTMLAnchorElement>(
				"a[data-print]",
			)) {
				function preview() {
					if (!canvas.clientWidth) return;
					canvas.dataset.print = link.dataset.print;
					canvas.classList.add("active");
					update(canvas);
				}
				function hide() {
					if (canvas.dataset.print !== link.dataset.print) return;
					canvas.classList.remove("active");
					update(canvas);
				}
				link.addEventListener("pointerenter", preview);
				link.addEventListener("focus", preview);
				link.addEventListener("pointerleave", hide);
				link.addEventListener("blur", hide);
			}
		}
		watch.observe(canvas);
		resize.observe(canvas);
	}
	document.addEventListener("visibilitychange", schedule);
	for (const dialog of dialogs) dialog.addEventListener("close", schedule);
	window.addEventListener("pagehide", (event) => {
		if (event.persisted) return;
		cancelAnimationFrame(frame);
		theme.disconnect();
		watch.disconnect();
		resize.disconnect();
	});
}
