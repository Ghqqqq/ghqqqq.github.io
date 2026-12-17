// Route rainfall down the steepest of the eight neighbouring cells. Traverse
// high to low so each tributary contributes its water and sediment downstream.
export function carveChannels(
	heights: Float32Array,
	columns: number,
	stride: number,
) {
	const rows = heights.length / columns;
	const order = Uint32Array.from(heights.keys()).sort(
		(a, b) => heights[b] - heights[a],
	);
	const runoff = new Float32Array(heights.length).fill(1);
	const silt = new Float32Array(heights.length);
	const delta = new Float32Array(heights.length);
	const drainage = new Uint8Array(heights.length);
	const offsets = [
		-1,
		1,
		-columns,
		columns,
		-columns - 1,
		-columns + 1,
		columns - 1,
		columns + 1,
	];
	for (const i of order) {
		if (
			heights[i] < 0.32 ||
			i < columns ||
			i >= columns * (rows - 1) ||
			i % columns === 0 ||
			i % columns === columns - 1
		)
			continue;
		let slope = 0,
			next = i;
		for (let j = 0; j < offsets.length; j++) {
			const k = i + offsets[j];
			const fall = (heights[i] - heights[k]) * (j < 4 ? 1 : Math.SQRT1_2);
			if (fall > slope) {
				slope = fall;
				next = k;
			}
		}
		const wet = Math.min(
			1,
			Math.log1p((runoff[i] - 1) * stride * stride * 32) / 3.1,
		);
		drainage[i] = Math.round(wet * 255);
		if (next === i || heights[next] < 0.32) {
			delta[i] = Math.min(0.025, silt[i]);
			continue;
		}
		runoff[next] += runoff[i] * 0.994;
		const capacity = wet * Math.min(0.115, (slope / stride) * 0.062);
		const incision = Math.min(
			slope * 0.47,
			Math.max(-0.018, (capacity - silt[i]) * 0.62),
		);
		delta[i] = -incision;
		silt[next] += silt[i] + incision;
	}
	// Feather the banks across adjacent samples. Keep the original coastline.
	for (let i = columns + 1; i < heights.length - columns - 1; i++) {
		if (heights[i] <= 0.33) continue;
		const banks =
			delta[i + 1] + delta[i - 1] + delta[i + columns] + delta[i - columns];
		heights[i] = Math.max(0.321, heights[i] + delta[i] * 0.6 + banks * 0.1);
	}
	return drainage;
}
