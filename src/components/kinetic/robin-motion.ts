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
