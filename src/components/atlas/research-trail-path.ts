export type TrailPoint = { x: number; z: number };
export type TrailStop = TrailPoint & {
	id: string;
	year: number;
	field: string;
	order: number;
};

const distance = (a: TrailPoint, b: TrailPoint) =>
	Math.hypot(a.x - b.x, a.z - b.z);

/** Years are factual; the shortest next step within the current field is presentation. */
export function orderTrailStops(stops: TrailStop[]) {
	const ordered: TrailStop[] = [];
	for (const year of [...new Set(stops.map((stop) => stop.year))].sort(
		(a, b) => a - b,
	)) {
		const remaining = stops.filter((stop) => stop.year === year);
		while (remaining.length) {
			const previous = ordered.at(-1);
			const continuing = remaining.filter(
				(stop) => stop.field === previous?.field,
			);
			const candidates = continuing.length ? continuing : remaining;
			candidates.sort(
				(a, b) =>
					(previous ? distance(previous, a) - distance(previous, b) : 0) ||
					a.order - b.order,
			);
			const next = candidates[0];
			ordered.push(next);
			remaining.splice(remaining.indexOf(next), 1);
		}
	}
	return ordered;
}

function pointDistance(p: TrailPoint, a: TrailPoint, b: TrailPoint) {
	const dx = b.x - a.x;
	const dz = b.z - a.z;
	const t = Math.max(
		0,
		Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)),
	);
	return distance(p, { x: a.x + t * dx, z: a.z + t * dz });
}

function orientation(a: TrailPoint, b: TrailPoint, c: TrailPoint) {
	return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

export function trailSegmentsCross(
	a: TrailPoint,
	b: TrailPoint,
	c: TrailPoint,
	d: TrailPoint,
) {
	return (
		orientation(a, b, c) * orientation(a, b, d) < -1e-10 &&
		orientation(c, d, a) * orientation(c, d, b) < -1e-10
	);
}

/** Bounded links cannot spline-overshoot. A visibility graph clears earlier links. */
export function routeTrailStops(stops: TrailPoint[]) {
	const path = stops.slice(0, 1);
	for (const target of stops.slice(1)) {
		const start = path.at(-1)!;
		const clear = (a: TrailPoint, b: TrailPoint) =>
			path.slice(1).every((d, index) => {
				const c = path[index];
				if (index === path.length - 2 && (a === start || b === start))
					return true;
				return (
					!trailSegmentsCross(a, b, c, d) &&
					Math.min(
						pointDistance(a, c, d),
						pointDistance(b, c, d),
						pointDistance(c, a, b),
						pointDistance(d, a, b),
					) > 0.12
				);
			});
		if (clear(start, target)) {
			path.push(target);
			continue;
		}
		// Only a crossing needs detours. Small radial candidates stay near its endpoints.
		const nodes = [
			start,
			target,
			...path.flatMap((point) =>
				Array.from({ length: 12 }, (_, i) => ({
					x: point.x + Math.cos((i * Math.PI) / 6) * 0.32,
					z: point.z + Math.sin((i * Math.PI) / 6) * 0.32,
				})),
			),
		];
		const costs = nodes.map(() => Number.POSITIVE_INFINITY);
		const previous = nodes.map(() => -1);
		const visited = new Set<number>();
		costs[0] = 0;
		while (!visited.has(1)) {
			let current = -1;
			for (let i = 0; i < nodes.length; i++)
				if (!visited.has(i) && (current < 0 || costs[i] < costs[current]))
					current = i;
			if (current < 0 || !Number.isFinite(costs[current]))
				throw new Error("Chronological trail has no clear route");
			visited.add(current);
			for (let i = 0; i < nodes.length; i++) {
				if (visited.has(i)) continue;
				const cost = costs[current] + distance(nodes[current], nodes[i]);
				if (cost < costs[i] && clear(nodes[current], nodes[i])) {
					costs[i] = cost;
					previous[i] = current;
				}
			}
		}
		const detour: TrailPoint[] = [];
		for (let i = 1; i !== 0; i = previous[i]) detour.unshift(nodes[i]);
		path.push(...detour);
	}
	return path;
}
