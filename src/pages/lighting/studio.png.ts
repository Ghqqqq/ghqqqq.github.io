import sharp from "sharp";

// A linear, high dynamic range studio panorama encoded in log2(1 + radiance).
// Bake once at build time. The softboxes are separable in longitude/latitude.
export async function GET() {
	const width = 4096;
	const height = 2048;
	const panels = [
		[0.26, 0.75, 0.119, 0.091, 6, 6, 6.2],
		[0.822, 0.46, 0.014, 0.36, 7, 7, 7.5],
		[0.849, 0.46, 0.002, 0.31, 19, 19, 20],
		[0.56, 0.25, 0.087, 0.07, 1, 1, 1],
		[0.11, 0.53, 0.011, 0.23, 10, 10, 10],
		[0.09, 0.53, 0.0021, 0.211, 16, 16, 17],
		[0.67, 0.62, 0.015, 0.13, 4, 4, 4],
		[0.72, 0.86, 0.184, 0.07, 0.6, 1, 1.6],
		[0.38, 0.38, 0.044, 0.21, 0.5, 0.8, 1.3],
		[0.05, 0.32, 0.08, 0.035, 3.4, 1.1, 0.6],
		[0.49, 0.57, 0.022, 0.24, 1.3, 0.45, 0.22],
		[0.51, 0.7, 0.25, 0.003, 13, 7, 3],
	];
	const pixels = Buffer.alloc(width * height * 3);
	const horizontal = panels.map(([x, , w]) =>
		Float32Array.from({ length: width }, (_, i) =>
			Math.exp(-(((i / width - x) / w) ** 8)),
		),
	);
	const line = new Float32Array(width * 3);
	for (let y = 0; y < height; y++) {
		const v = 1 - y / height;
		line.fill(0.014 + 0.084 * v);
		panels.forEach(([, cy, , h, red, green, blue], i) => {
			const scale = Math.exp(-(((v - cy) / h) ** 8));
			if (scale < 0.0001) return;
			for (let x = 0; x < width; x++) {
				const f = horizontal[i][x] * scale;
				line[3 * x] += f * red;
				line[3 * x + 1] += f * green;
				line[3 * x + 2] += f * blue;
			}
		});
		for (let i = 0; i < line.length; i++)
			pixels[y * line.length + i] = Math.min(
				255,
				Math.round(51 * Math.log2(1 + line[i])),
			);
	}
	const png = await sharp(pixels, { raw: { width, height, channels: 3 } })
		.png({ compressionLevel: 9 })
		.toBuffer();
	return new Response(new Uint8Array(png), {
		headers: { "Content-Type": "image/png" },
	});
}
