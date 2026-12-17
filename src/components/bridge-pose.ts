export function bridgePose(distance: number, instrument: boolean) {
	function phase(start: number, end: number) {
		const t = Math.max(0, Math.min(1, (distance - start) / (end - start)));
		return t * t * (3 - 2 * t);
	}
	return {
		pivot: phase(0, 0.78),
		mask: phase(0.14, 0.97),
		ink: phase(0.05, 0.52),
		pin: phase(0.05, 0.9),
		section: instrument ? phase(0.16, 0.95) : 1,
		lift: instrument ? 1 : 1 + (1 - phase(0.04, 0.94)) * 0.72,
		travel: phase(0.4, 1),
		plate: phase(0.28, 0.85),
	};
}
