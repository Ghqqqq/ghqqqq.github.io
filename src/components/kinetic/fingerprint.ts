type RecordKey = {
	id: string;
	data: {
		year: number;
		homepageCategory?: string;
		lineage?: { sourceId: string };
	};
};

function hash(key: string) {
	let n = 2166136261;
	for (const c of key) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
	return n >>> 0;
}

// A shared source defines the silhouette; the specific paper defines the lay
// and meridian. No collection index, so a new release cannot renumber a shape.
export function fingerprint(paper: RecordKey, collection: RecordKey[]) {
	const source =
		collection.find((p) => p.id === paper.data.lineage?.sourceId) ?? paper;
	const family = hash(
		`${source.id}:${source.data.homepageCategory ?? "other"}`,
	);
	const trace = hash(
		`${paper.id}:${paper.data.year}:${paper.data.homepageCategory ?? "other"}`,
	);
	return `${family.toString(36)}-${trace.toString(36)}`;
}

export function decodePrint(code: string) {
	const [family, trace] = code.split("-").map((n) => Number.parseInt(n, 36));
	return {
		lobes: 3 + (family % 6),
		turn: (((family >>> 5) % 128) * Math.PI) / 64,
		twist: 2 + ((family >>> 13) % 5),
		swell: 0.26 + ((family >>> 18) % 11) / 46,
		meridian: ((trace >>> 12) % 137) / 137,
		tilt: (((trace >>> 3) % 41) - 20) / 80,
	};
}

// Sample exactly the same surface for the instrument, index and full plate.
export function printPoint(
	print: ReturnType<typeof decodePrint>,
	t: number,
	u: number,
) {
	const { lobes, swell, twist, tilt } = print;
	const wave = t * lobes;
	const r =
		1.05 +
		swell * Math.cos(wave + 0.48 * Math.sin(u)) +
		0.26 * Math.cos(u + t * twist);
	return {
		x: r * Math.cos(t),
		y: r * Math.sin(t),
		z:
			0.48 * Math.sin(wave) +
			0.33 * Math.sin(u + t * twist) +
			tilt * Math.cos(2 * t),
	};
}
