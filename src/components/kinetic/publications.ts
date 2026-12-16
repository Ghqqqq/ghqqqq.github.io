import { getCollection } from "astro:content";
import { fingerprint } from "./fingerprint";

export async function byPublicationDate() {
	const papers = (await getCollection("publications")).sort(
		(a, b) =>
			b.data.year - a.data.year ||
			b.data.createdAt.getTime() - a.data.createdAt.getTime(),
	);
	return papers.map((paper) => ({
		...paper,
		print: fingerprint(paper, papers),
	}));
}

export function paperPath(id: string) {
	return `/kinetic/publications/${id}/`;
}
