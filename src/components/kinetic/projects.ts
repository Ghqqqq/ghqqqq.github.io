import { getCollection } from "astro:content";

export async function projectCatalogue() {
	const projects = await getCollection("projects");
	return projects
		.sort((a, b) => b.data.date.getTime() - a.data.date.getTime())
		.map((project, index) => ({
			project,
			number: String(index + 1).padStart(2, "0"),
			href: `/kinetic/projects/${project.id}/`,
		}));
}
