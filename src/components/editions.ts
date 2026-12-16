export type Edition = "kinetic" | "atlas";

// These public catalogue URLs predate both editions. Keep their identifiers
// stable even when the article is rendered as a kinetic folio.
export function otherEdition(from: Edition, path: string, hash = "") {
	const item = path.replace(/^\/kinetic(?=\/|$)/, "").replace(/\/+$/, "");
	if (/^\/(publications|projects)(\/|$)/.test(item)) {
		const base = from === "atlas" ? "/kinetic" : "";
		const anchor =
			from === "atlas"
				? hash.replace(/^#publications-(\d+)$/, "#year-$1")
				: hash.replace(/^#year-(\d+)$/, "#publications-$1");
		return `${base + item}/${anchor}`;
	}
	if (from === "atlas") {
		if (hash === "#index") return "/kinetic/publications/";
		if (/^#paper-[a-zA-Z0-9_-]+$/.test(hash))
			return `/kinetic/publications/${hash.slice(7)}/`;
		if (hash === "#overview") return "/kinetic/";
		if (hash === "#journey" || hash === "#profile") return "/kinetic/#about";
		if (hash === "#practice") return "/kinetic/#experience";
		return `/kinetic/${hash}`;
	}
	if (hash === "#home") return "/atlas/";
	if (hash === "#about") return "/atlas/#profile";
	if (hash === "#experience") return "/atlas/#practice";
	return `/atlas/${hash}`;
}
