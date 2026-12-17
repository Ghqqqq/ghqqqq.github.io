import { MathUtils } from "three";

const { clamp, smoothstep, degToRad } = MathUtils;

export function glance(field: number) {
	window.dispatchEvent(new CustomEvent("kinetic:glance", { detail: field }));
}

// A brief rest only after sustained inactivity. Inputs wake the portrait
// through the same damping as a gaze change.
export function repose(idle: number) {
	const t = idle % 32;
	return smoothstep(t, 22, 22.47) * (1 - smoothstep(t, 23.76, 24.15));
}

// Keep the face within the angles supported by the painted front view.
export function facing(x: number, y: number, tilt: number) {
	return {
		yaw: degToRad(17) * clamp(x, -1, 1),
		pitch: degToRad(8) * clamp(y, -1, 1),
		roll: degToRad(8) * clamp(tilt, -1, 1),
	};
}

// A fast close, a brief contact, then a softer opening. The second blink
// in a pair is lighter than the first.
export function blink(time: number) {
	const t = time % 17.3;
	const lid = (start: number) =>
		smoothstep(t - start, 0, 0.083) * (1 - smoothstep(t - start, 0.128, 0.27));
	return lid(2.1) + lid(6.9) + 0.82 * lid(7.29) + lid(12.86);
}

export function headTilt(time: number) {
	const t = time % 13.8;
	const cock = (start: number) =>
		smoothstep(t - start, 0, 0.39) * (1 - smoothstep(t - start, 1.14, 1.92));
	return 0.82 * cock(0.75) - 0.67 * cock(5.57) + 0.46 * cock(10.02);
}

// A short history preserves the eye-to-head delay even on slow displays.
// Dragging bypasses the delay so the face stays under the pointer.
export function attentionDelay(seconds = 0.12) {
	const history: { time: number; x: number; y: number }[] = [];
	return (time: number, x: number, y: number, immediate: boolean) => {
		if (immediate) history.length = 0;
		history.push({ time, x, y });
		while (history.length > 1 && history[1].time <= time - seconds)
			history.shift();
		return history[0];
	};
}

// A quick head dip, a one-eyed blink and a delayed crest flick.
export function greeting(age: number) {
	const beat = (a: number, b: number, c: number, d: number) =>
		smoothstep(age, a, b) * (1 - smoothstep(age, c, d));
	return {
		nod: 0.71 * beat(0, 0.15, 0.17, 0.35) - 0.43 * beat(0.17, 0.38, 0.5, 0.93),
		roll: -0.93 * beat(0.09, 0.34, 0.56, 1.01),
		wink: beat(0.15, 0.24, 0.46, 0.62),
		shine: beat(0, 0.16, 0.28, 0.76),
		crest:
			6 * beat(0.08, 0.25, 0.39, 0.61) - 2.7 * beat(0.35, 0.55, 0.67, 1.05),
	};
}

export function startle(age: number) {
	return smoothstep(age, 0, 0.095) * (1 - smoothstep(age, 0.1, 0.52));
}
