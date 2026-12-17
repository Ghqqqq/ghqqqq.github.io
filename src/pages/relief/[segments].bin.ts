import type { APIContext } from "astro";
import { fields } from "../../components/atlas/atlas-data";
import { carveChannels } from "../../components/atlas/erosion";
import { terrainElevation } from "../../components/atlas/terrain";
import { bakeTerrainLighting } from "../../components/atlas/terrain-lighting";

export function getStaticPaths() {
	return ["430", "670"].map((segments) => ({ params: { segments } }));
}

export function GET({ params }: APIContext) {
	const segments = Number(params.segments);
	const cols = segments + 1;
	const rows = Math.round((segments * 28) / 34) + 1;
	const heights = Float32Array.from({ length: cols * rows }, (_, i) =>
		terrainElevation(
			((i % cols) * 34) / segments - 17,
			(Math.floor(i / cols) * 28) / (rows - 1) - 14,
			fields,
		),
	);
	const streams = carveChannels(heights, cols, 34 / segments);
	const light = bakeTerrainLighting(heights, cols, rows, 34, 28);
	// Interleaved fixed point height, ambient occlusion, sunlight, runoff.
	const bytes = new Uint8Array(5 * heights.length);
	const view = new DataView(bytes.buffer);
	for (let i = 0; i < heights.length; i++) {
		view.setInt16(i * 5, Math.round(heights[i] * 4096), true);
		bytes[i * 5 + 2] = Math.round(light[i * 2] * 255);
		bytes[i * 5 + 3] = Math.round(light[i * 2 + 1] * 255);
		bytes[i * 5 + 4] = streams[i];
	}
	return new Response(bytes, {
		headers: { "Content-Type": "application/octet-stream" },
	});
}
