export function readRelief(bytes: ArrayBuffer, segments: number) {
	const rows = Math.round((segments * 28) / 34) + 1;
	const count = (segments + 1) * rows;
	if (bytes.byteLength !== 5 * count) throw new Error("Incomplete relief");
	const data = new DataView(bytes);
	const heights = new Float32Array(count);
	const lighting = new Float32Array(count * 2);
	const drainage = new Uint8Array(count);
	for (let i = 0; i < count; i++) {
		heights[i] = data.getInt16(5 * i, true) / 4096;
		lighting[2 * i] = data.getUint8(5 * i + 2) / 255;
		lighting[2 * i + 1] = data.getUint8(5 * i + 3) / 255;
		drainage[i] = data.getUint8(5 * i + 4);
	}
	return { heights, lighting, drainage };
}

export async function loadRelief(segments: number) {
	const response = await fetch(`/relief/${segments}.bin`, {
		signal: AbortSignal.timeout(5000),
	});
	if (!response.ok) throw new Error("Relief unavailable");
	return readRelief(await response.arrayBuffer(), segments);
}

// The two triangles of PlaneGeometry meet on the upper-right to lower-left
// diagonal. Interpolate that exact surface for the trail, labels and camera.
export function surfaceHeight(heights: Float32Array, columns: number) {
	const rows = heights.length / columns;
	return (x: number, z: number) => {
		const u = Math.max(0, Math.min(1, (x + 17) / 34)) * (columns - 1);
		const v = Math.max(0, Math.min(1, (z + 14) / 28)) * (rows - 1);
		const col = Math.min(columns - 2, Math.floor(u)),
			row = Math.min(rows - 2, Math.floor(v));
		const i = row * columns + col;
		const dx = u - col,
			dz = v - row;
		if (dx + dz <= 1)
			return (
				heights[i] * (1 - dx - dz) +
				heights[i + 1] * dx +
				heights[i + columns] * dz
			);
		return (
			heights[i + columns + 1] * (dx + dz - 1) +
			heights[i + 1] * (1 - dz) +
			heights[i + columns] * (1 - dx)
		);
	};
}
