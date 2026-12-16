import { Curve, Vector3 } from "three";

// A single path underlies the wound core and the line engraving on the page.
export class FeedbackLoop extends Curve<Vector3> {
	// biome-ignore lint/complexity/noUselessConstructor: Three's Curve constructor is protected.
	constructor() {
		super();
	}
	getPoint(t: number, point = new Vector3()) {
		const a = t * Math.PI * 2;
		return point.set(
			0.485 * (Math.sin(a) + 2 * Math.sin(2 * a)),
			0.485 * (Math.cos(a) - 2 * Math.cos(2 * a)),
			-0.59 * Math.sin(3 * a),
		);
	}
}
