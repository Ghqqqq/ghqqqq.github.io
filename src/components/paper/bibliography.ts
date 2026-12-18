import type { CollectionEntry } from "astro:content";
import { byPublicationDate } from "../kinetic/publications";

type Metadata = CollectionEntry<"publications">["data"];

export function resources(id: string, data: Metadata) {
	const preprint = data.link?.match(
		/^https:\/\/arxiv\.org\/abs\/([\d.]+(?:v\d+)?)$/,
	)?.[1];
	const scholar =
		"https://scholar.google.com/scholar?q=" +
		encodeURIComponent(`"${data.title}"`);
	const venue =
		data.status === "submitted"
			? data.venue
			: data.status === "preprint" && preprint
				? "arXiv"
				: (data.venueShort ?? data.venue);
	const track = data.venue.match(/\(.*?\d{4}, (.+)\)$/)?.[1];
	const title = data.title.replace(/([&%#$])/g, "\\$1");
	const author = data.authors.split(", ").map((a) => a.replace(/\*$/, ""));
	const kind =
		data.status === "journal"
			? "article"
			: data.status === "conference"
				? "inproceedings"
				: "misc";
	const surname = author[0].split(" ").at(-1)?.toLowerCase();
	const label = `${surname}${data.year}${id.split("-").slice(0, 3).join("")}`;
	const publication =
		kind === "article"
			? "journal"
			: kind === "inproceedings"
				? "booktitle"
				: "note";
	const fields = [
		`title = {{${title}}}`,
		`author = {${author.join(" and ")}}`,
		`year = {${data.year}}`,
		...(preprint
			? [`eprint = {${preprint}}`, "archivePrefix = {arXiv}"]
			: [`${publication} = {${data.venue.replace(/&/g, "\\&")}}`]),
		...(data.link ? [`url = {${data.link}}`] : []),
	];
	return {
		venue,
		track,
		scholar,
		pdf: preprint ? `https://arxiv.org/pdf/${preprint}` : undefined,
		bibtex: `@${kind}{${label},\n  ${fields.join(",\n  ")}\n}`,
	};
}

// Number the unfiltered bibliography from oldest to newest. Adding a newer
// paper won't change the indices of the existing cross-references.
export async function bibliography() {
	const papers = await byPublicationDate();
	return papers.map(({ id, data, print, body }, i) => ({
		id,
		data,
		print,
		body,
		number: papers.length - i,
		...resources(id, data),
	}));
}

export type Entry = Awaited<ReturnType<typeof bibliography>>[number];
