// Each division of the engraved scale links to a real section. The outer
// envelope is taller in years with more publications.
export function mountScale(scale: HTMLElement) {
	const canvas = scale.querySelector("canvas")!;
	const pen = canvas.getContext("2d");
	const marks = Array.from(scale.querySelectorAll("a"));
	if (!pen || !marks.length) return;
	const weights = marks.map((a) => Number(a.dataset.weight));
	const peak = Math.max(...weights);
	let active = -1;

	function engrave() {
		if (!pen) return;
		const { clientWidth: width, clientHeight: height } = canvas;
		if (!width || !height) return;
		const dpr = Math.min(3, Math.max(2, devicePixelRatio));
		canvas.width = Math.round(width * dpr);
		canvas.height = Math.round(height * dpr);
		pen.scale(dpr, dpr);
		const style = getComputedStyle(scale);
		const ink = style.getPropertyValue("--ink").trim();
		const accent = style.getPropertyValue("--red").trim();
		const step = width / marks.length;
		const ticks = Math.max(8, Math.round(step / 19) * 4);
		const baseline = height - 1;
		const tau = Math.PI * 2;
		const layers = width > 450 ? 42 : 30;
		const projects = scale.dataset.scale === "projects";

		pen.strokeStyle = ink;
		pen.globalAlpha = 0.4;
		pen.lineWidth = 0.65;
		pen.beginPath();
		for (let i = 0; i <= ticks * marks.length; i++) {
			const x = (i / ticks) * step;
			pen.moveTo(x, baseline);
			pen.lineTo(x, baseline - (i % 4 === 0 ? 7 : 3));
		}
		pen.moveTo(0, baseline);
		pen.lineTo(width, baseline);
		pen.stroke();

		// A twisted ribbon projected onto the dial. All strokes share a
		// single envelope, so the curve remains legible on narrow screens.
		const samples = Math.round(width * 1.3);
		const points = Array.from({ length: samples + 1 }, (_, idx) => {
			const t = idx / samples;
			const pos = t * marks.length - 0.5;
			let height = 0;
			for (const [i, count] of weights.entries()) {
				height +=
					(0.3 + (0.7 * count) / peak) * Math.exp(-3.5 * (pos - i) ** 2);
			}
			const peakAt = Math.exp(-4 * (pos - active) ** 2);
			const amplitude = Math.min(1, height) * Math.sin(t * Math.PI) ** 0.28;
			const phase = tau * (projects ? 2.1 : 2.65) * t;
			return { t, amplitude, phase, peakAt };
		});
		for (let k = 0; k <= layers; k++) {
			const selected = k === layers;
			const angle = selected ? 0.54 : (k / layers) * tau;
			pen.strokeStyle = selected ? accent : ink;
			pen.globalAlpha = selected ? 1 : 0.28 + 0.12 * Math.cos(angle);
			pen.lineWidth = selected ? 1.5 : 0.7;
			pen.beginPath();
			for (const { t, amplitude, phase, peakAt } of points) {
				const x = t * width + 0.08 * step * amplitude * Math.cos(angle + phase);
				const twist =
					0.55 +
					0.27 * Math.sin(phase + angle) +
					0.18 * Math.sin(phase * 2 - angle);
				const lift = active < 0 ? 1 : 0.73 + 0.3 * peakAt;
				const y = baseline - 13 - (height - 19) * amplitude * twist * lift;
				pen.lineTo(x, y);
			}
			pen.stroke();
		}
	}
	function highlight(index: number) {
		if (index === active) return;
		active = index;
		engrave();
	}
	marks.forEach((link, index) => {
		link.addEventListener("pointerenter", () => highlight(index));
		link.addEventListener("focus", () => highlight(index));
	});
	scale.addEventListener("pointerleave", () => highlight(-1));
	scale.addEventListener("focusout", () => highlight(-1));
	const resize = new ResizeObserver(engrave);
	resize.observe(canvas);
	const theme = new MutationObserver(engrave);
	theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
}
