export const editions = { paper: "Paper", kinetic: "Kinetic", atlas: "Atlas" };
export type Edition = keyof typeof editions;

// Atlas keeps the original, unprefixed catalogue URLs. Paper's project
// catalogue lives on its homepage, but every project has its own page.
export function editionPath(to: Edition, path: string, hash = "") {
	const item = path
		.replace(/^\/(kinetic|paper)(?=\/|$)/, "")
		.replace(/\/+$/, "");
	const prefix = to === "atlas" ? "" : `/${to}`;
	if (/^\/(publications|projects)(\/|$)/.test(item)) {
		if (item === "/projects" && to === "paper")
			return /^#[a-z0-9-]+$/.test(hash) && hash !== "#top" && hash !== "#home"
				? `/paper/#project-${hash.slice(1)}`
				: "/paper/#projects";
		if (item === "/publications" && /^#ref-[a-zA-Z0-9_-]+$/.test(hash))
			return `${prefix}/publications/${hash.slice(5)}/`;
		if (
			hash === "#top" ||
			hash === "#home" ||
			(to === "paper" && item.split("/").length > 2)
		)
			return `${prefix + item}/`;
		const anchor =
			to === "atlas"
				? hash.replace(/^#year-(\d+)$/, "#publications-$1")
				: hash.replace(/^#publications-(\d+)$/, "#year-$1");
		return `${prefix + item}/${anchor}`;
	}
	if (/^#(?:paper|ref)-[a-zA-Z0-9_-]+$/.test(hash))
		return `${prefix}/publications/${hash.replace(/^#(paper|ref)-/, "")}/`;
	if (hash === "#index") return `${prefix}/publications/`;
	if (hash === "#projects" || hash.startsWith("#project-"))
		return `${prefix}/projects/${hash === "#projects" ? "" : hash.replace("#project-", "#")}`;
	const aliases: Record<string, string> = {
		"#overview": "",
		"#home": "",
		"#top": "",
		"#profile": "#about",
		"#journey": "#about",
		"#practice": "#experience",
		"#publications": "#research",
	};
	let anchor = aliases[hash] ?? hash;
	if (to === "atlas") {
		if (anchor === "#about") anchor = "#profile";
		if (anchor === "#experience") anchor = "#practice";
	}
	return `/${to}/${anchor}`;
}

export function otherEdition(
	from: Exclude<Edition, "paper">,
	path: string,
	hash = "",
) {
	return editionPath(from === "atlas" ? "kinetic" : "atlas", path, hash);
}
