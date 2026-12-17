const secondsPerDay = 86_400;
const tau = 2 * Math.PI;

// The electronic readout and the movement use the same UTC+8 wall clock.
// Phase is absolute: after a hidden tab resumes no missed tick is replayed.
export function shanghaiTime(epochMs: number) {
	const local = epochMs / 1000 + 8 * 3600;
	const seconds = Math.floor(local);
	const day = ((seconds % secondsPerDay) + secondsPerDay) % secondsPerDay;
	const hour = Math.floor(day / 3600);
	const minute = Math.floor(day / 60) % 60;
	const second = day % 60;
	const t = Math.min(1, (local - seconds) / 0.105);
	const step = t * t * (3 - 2 * t);
	const daylight = Math.max(
		0,
		Math.min(1, 0.5 - 1.5 * Math.cos((day * tau) / secondsPerDay)),
	);
	return {
		hour,
		minute,
		second,
		daylight: daylight * daylight * (3 - 2 * daylight),
		hand: (-(second - 1 + step) * tau) / 60,
		wheel: ((second - 1 + step) * tau) / 20,
		fork: (second % 2 ? 1 : -1) * (2 * step - 1) * 0.14,
	};
}
