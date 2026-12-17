export const skies = ["clear", "clouds", "rain", "mist", "snow"] as const;
export type Sky = (typeof skies)[number];
export type Weather = "auto" | Sky;

export function resolveWeather(value: string | null): Weather {
	return skies.find((sky) => sky === value) ?? "auto";
}

// Cover, rain, snowfall, valley fog. These are visual weights, not a forecast.
type Air = [number, number, number, number];
const air: Record<Sky, Air> = {
	clear: [0, 0, 0, 0],
	clouds: [0.74, 0, 0, 0.13],
	rain: [1, 1, 0, 0.25],
	mist: [0.21, 0, 0, 1],
	snow: [0.79, 0, 1, 0.33],
};

const cycle: readonly Sky[] = ["clouds", "rain", "mist", "snow", "clear"];
const interval = 14;
export const weatherPeriod = cycle.length * interval;

function mix(from: Air, to: Air, t: number): Air {
	const u = Math.min(1, Math.max(0, t));
	const a = u * u * (3 - 2 * u);
	return [
		from[0] + (to[0] - from[0]) * a,
		from[1] + (to[1] - from[1]) * a,
		from[2] + (to[2] - from[2]) * a,
		from[3] + (to[3] - from[3]) * a,
	];
}

// Track only time spent looking at the relief. Pausing, reading a paper
// and returning from another tab must not skip forward to a new storm.
export function weatherSystem(initial: Weather) {
	let mode = initial;
	let sky: Sky = initial === "auto" ? cycle[0] : initial;
	let age = 0,
		transition = 0;
	let weights = air[sky];
	let origin = weights;
	return {
		get sky() {
			return sky;
		},
		get weights() {
			return weights;
		},
		update(next: Weather, dt: number, instant = false) {
			if (mode === next && !dt) return weights;
			if (mode !== next) {
				mode = next;
				age = 0;
				origin = weights;
				transition = instant ? 0 : 1;
			}
			age = (age + dt) % weatherPeriod;
			const index = Math.floor(age / interval);
			const progress = ((age % interval) - 9) / 5;
			sky =
				mode === "auto"
					? cycle[(index + Number(progress >= 0.5)) % cycle.length]
					: mode;
			const target =
				mode === "auto" && progress > 0
					? mix(
							air[cycle[index]],
							air[cycle[(index + 1) % cycle.length]],
							progress,
						)
					: air[sky];
			transition = Math.max(0, transition - dt / 1.25);
			weights = transition ? mix(origin, target, 1 - transition) : target;
			return weights;
		},
	};
}
