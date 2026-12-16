import { ramp } from "./staging";

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// The physical dial covers 7.22 scene units. Match the knot's centre and
// diameter in both renderers while the wireframe dissolves into the print.
export const dialSpan = 7.22;
export function handoffPose(p: number, compact: boolean) {
	return {
		align: ramp(p, 0.02, 0.24),
		drop: compact ? 0 : 1.25 * ramp(p, 0.08, 0.32),
	};
}

export function passage() {
	const anchor = document.querySelector<HTMLElement>(".plate-dock")!;
	const plate = anchor.querySelector("canvas")!;
	const about = document.querySelector<HTMLElement>("#about")!;
	const chapter = anchor.parentElement!;
	const stage = document.querySelector<HTMLElement>(".stage")!;
	const caption = stage.querySelector<HTMLElement>(".caption")!;
	const art = stage.querySelector<HTMLElement>(".art")!;
	const silk = document.createElement("div");
	silk.className = "filament";
	silk.setAttribute("aria-hidden", "true");
	document.body.append(silk);
	let departed = false;

	function place(
		target: DOMRect,
		x: number,
		y: number,
		size: number,
		opacity: number,
	) {
		const dx = x - target.x - target.width / 2;
		const dy = y - target.y - target.height / 2;
		plate.style.transform = `translate(${dx}px,${dy}px) scale(${size / target.width})`;
		plate.style.opacity = String(opacity);
	}

	// The transfer stays on the instrument side until the gap below the
	// bibliography arrives. Only then does it cross into the left margin.
	function desktop(p: number, disk: DOMRect, page: number) {
		const box = anchor.getBoundingClientRect();
		const col = chapter.getBoundingClientRect();
		const { drop } = handoffPose(p, false);
		const x0 = disk.x + disk.width * (0.5 - 0.51 / dialSpan);
		const y0 = disk.y + disk.height * (0.5 + (0.1 + drop) / dialSpan);
		const lane = col.x + col.width * 0.73;
		const yGap = page - 63;
		const x = mix(
			mix(x0, lane, ramp(p, 0.4, 0.69)),
			box.x + box.width / 2,
			ramp(p, 0.86, 1),
		);
		const y = mix(
			mix(y0, yGap, ramp(p, 0.36, 0.56)),
			box.y + box.height / 2,
			ramp(p, 0.66, 1),
		);
		const startSize = disk.width * ((4 * 0.85 * 0.47) / dialSpan);
		const narrow = Math.min(112, col.width * 0.36);
		const width = mix(
			mix(startSize, narrow, ramp(p, 0.35, 0.54)),
			box.width,
			ramp(p, 0.84, 1),
		);
		place(box, x, y, width, ramp(p, 0.255, 0.405));
	}

	function mobile(p: number, disk: DOMRect, page: number) {
		const box = anchor.getBoundingClientRect();
		const x0 = disk.x + 0.5 * disk.width;
		const y0 = disk.y + 0.5 * disk.height;
		const rim = innerWidth * 0.975;
		const tuck = ramp(p, 0.36, 0.97) * (1 - 0.44 * ramp(y0, -35, 138));
		// Unroll in the space below the final link, never over a paper.
		const unfold = ramp(page, innerHeight * 0.35, innerHeight * 0.47 + 62);
		const edge = mix(
			Math.min(y0 + disk.height * 0.36, innerHeight * 0.4),
			innerHeight * 0.47,
			1 - ramp(y0, -180, -15),
		);
		const y = mix(box.y + box.width / 2, mix(y0, edge, tuck), unfold);
		const x = mix(box.x + box.width / 2, mix(x0, rim, tuck), unfold);
		const width = mix(
			box.width,
			mix(
				disk.width * ((4 * 1.015) / dialSpan),
				Math.min(17, innerWidth * 0.046),
				tuck,
			),
			unfold,
		);
		const fine = ramp(tuck, 0.67, 0.98) * unfold;
		silk.style.opacity = String(fine);
		silk.style.top = `${y}px`;
		place(box, x, y, width, ramp(p, 0.255, 0.405) * (1 - fine));
	}

	return function handover(disk: DOMRect, compact: boolean, still: boolean) {
		const page = about.getBoundingClientRect().top;
		const h = stage.offsetHeight;
		const p = still
			? 0
			: compact
				? 1 -
					ramp(
						disk.y + disk.height * 0.5,
						65,
						Math.min(0.51 * innerHeight, disk.height * 0.51 + 97),
					)
				: 1 - ramp(page, Math.max(86, Math.min(0.175 * h, h - 550)), h);
		if (p !== 0 || departed) {
			const chrome = 1 - ramp(p, 0, 0.18);
			caption.style.opacity = String(chrome);
			caption.inert = chrome < 0.01;
			art.inert = p > 0.1;
			// Return the animated drawing to the knot's pose on reverse scroll.
			if (p > 0 && p < 0.8)
				plate.dataset.registration = String(1 - ramp(p, 0.405, 0.8));
			else delete plate.dataset.registration;
			departed = p > 0;
		}
		if (!compact || p <= 0 || page <= innerHeight * 0.35)
			silk.style.opacity = "0";
		if (
			p <= 0 ||
			(!compact && p >= 1) ||
			(compact && page <= innerHeight * 0.35)
		) {
			plate.style.removeProperty("transform");
			plate.style.removeProperty("opacity");
		} else if (compact) mobile(p, disk, page);
		else desktop(p, disk, page);
		return p;
	};
}
