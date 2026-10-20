/** Month-precise entries precede year-only entries; equal dates retain editorial order. */
export function sortFieldLog<T extends { date: string }>(
	entries: readonly T[],
): T[] {
	return [...entries].sort((a, b) => Number(b.date) - Number(a.date));
}
