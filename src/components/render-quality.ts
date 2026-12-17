// Pixel cost grows with the square of DPR. Bound the entire drawing buffer,
// rather than assuming every phone is slow or every large monitor has a GPU.
export function nativeRatio(width: number, height: number, dpr: number) {
	const cap = Math.sqrt(6_300_000 / Math.max(1, width * height));
	return Math.min(3, dpr, cap, 8192 / Math.max(1, width, height));
}

export function renderQuality() {
	let native = 1;
	let previous = 0;
	let slow = 0;
	let fast = 0;
	let tier = 0;
	let cooldown = 0;
	const steps = [1, 0.82, 0.66, 0.52];
	const ratio = () => native * steps[tier];
	return {
		resize(width: number, height: number, dpr: number) {
			native = nativeRatio(width, height, dpr);
			previous = slow = fast = 0;
			return ratio();
		},
		// Compare *presented* frames. The resting animation intentionally runs
		// at 30 Hz, so it must not be judged against the interaction budget.
		sample(now: number, interacting: boolean, still: boolean) {
			const elapsed = now - previous;
			const interrupted = !previous || elapsed > 450;
			previous = now;
			if (still || interrupted || now < cooldown) {
				slow = fast = 0;
				return still ? native : ratio();
			}
			const late = elapsed > (interacting ? 29 : 53);
			slow = late ? slow + 1 : Math.max(0, slow - 1);
			fast = elapsed < (interacting ? 19 : 38) ? fast + 1 : 0;
			if (slow >= 7 && tier + 1 < steps.length && ratio() > 1.18) {
				tier++;
				cooldown = now + 1200;
			} else if (fast >= 100 && tier > 0) {
				tier--;
				cooldown = now + 2200;
			}
			return ratio();
		},
	};
}
