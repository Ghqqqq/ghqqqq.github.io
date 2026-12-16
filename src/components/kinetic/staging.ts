// Smooth position and zero velocity at both ends, also when scrolling back.
export function ramp(t: number, start: number, end: number) {
	const x = Math.max(0, Math.min(1, (t - start) / (end - start)));
	return x * x * (3 - 2 * x);
}

// The pose functions already ease each phase. A bounded linear drive here
// gives the alignment and extraction phases equal time, even on reversal.
export function advance(from: number, to: number, step: number) {
	return from + Math.sign(to - from) * Math.min(step, Math.abs(to - from));
}

export const assemblyDuration = 2.04;

export function assembly(seconds: number) {
	return {
		draft: 1 - ramp(seconds, 0.09, 1.08),
		weave: ramp(seconds, 0.22, 1.47),
		sweep: 5.1 - 10.2 * ramp(seconds, 1.27, assemblyDuration),
		turn: 1 - ramp(seconds, 0, 1.67),
	};
}

export function insertion(i: number, seconds: number) {
	const delay = 0.115 * (2 - i);
	return 1 - ramp(seconds, delay, 1.12 + delay);
}

export function ringPose(
	i: number,
	time: number,
	split: number,
	intro: number,
) {
	const [x, y, z] = [
		[0.49, -0.51, -0.12],
		[-1.06, -0.2, 0.36],
		[0.13, 1.08, 0.28],
	][i];
	// Keep all three centres coincident until the races are parallel.
	const delay = i * 0.041;
	const s = ramp(split, delay, 0.47 + delay);
	const lift = ramp(split, 0.56, 1);
	const height = lift * (1 - i) * 2.47;
	const rest = 1 - s;
	return {
		// Compensate for the camera elevation of each shelf. The three
		// apparent ellipses should be readable even on a narrow display.
		pitch:
			rest * (x + 0.17 * Math.sin(time * 0.23 + i) + (i - 1.3) * intro) -
			s * 1.315 +
			height * 0.046,
		yaw: rest * (y + 0.18 * Math.cos(time * 0.24 + i) + (i - 0.6) * intro),
		roll: z * rest,
		depth: -height * 0.27,
		height,
		turn:
			time * [0.076, -0.12, 0.094][i] +
			[0.27, 1.2, -0.15][i] +
			(i - 0.9) * 1.65 * intro,
	};
}
