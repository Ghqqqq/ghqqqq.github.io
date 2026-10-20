import screenshots from "../data/codex-overleaf-screenshots.json";
import snapshots from "../data/project-github.json";
import { compareVersions, loadGitHubProject } from "./projects/github.mjs";

export type GitHubProject = Awaited<ReturnType<typeof loadGitHubProject>>;
const cache = new Map<string, Promise<GitHubProject>>();

export function getProjectGitHub(
	repository?: string,
): Promise<GitHubProject | undefined> {
	if (!repository) return Promise.resolve(undefined);
	if (!cache.has(repository)) {
		const snapshot = snapshots[repository as keyof typeof snapshots] ?? {
			stars: null,
			asOf: "",
			releases: [],
		};
		cache.set(
			repository,
			loadGitHubProject(repository, snapshot).then((data) => {
				console.info(
					`[projects] ${repository}: ${data.source}${data.asOf ? ` as of ${data.asOf}` : " (no snapshot)"}`,
				);
				return data;
			}),
		);
	}
	return cache.get(repository)!;
}

export async function screenshotEdition(set?: string) {
	if (set !== "codex-overleaf") return undefined;
	const data = await getProjectGitHub("Ghqqqq/codex-overleaf-link");
	const newer =
		data?.latestStable &&
		compareVersions(screenshots.version, data.latestStable.tag) > 0;
	return `${screenshots.version}${newer ? " (pre-release)" : ""}`;
}

export const releaseUrl = (repository: string, tag: string) =>
	`https://github.com/${repository}/releases/tag/${encodeURIComponent(tag)}`;

export const monthLabel = (date: string) =>
	new Intl.DateTimeFormat("en", {
		month: "short",
		timeZone: "UTC",
	}).format(new Date(`${date.slice(0, 7)}-01T00:00:00Z`));
