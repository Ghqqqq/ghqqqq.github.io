import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compareVersions } from "../src/lib/projects/github.mjs";

export async function syncAssets(
	repositoryPath,
	root = fileURLToPath(new URL("../", import.meta.url)),
) {
	const source = resolve(repositoryPath, "assets/readme");
	const folders = (await readdir(source, { withFileTypes: true }))
		.filter(
			(entry) =>
				entry.isDirectory() &&
				/^v?\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(entry.name),
		)
		.map((entry) => entry.name)
		.sort(compareVersions);
	const version = folders.at(-1);
	if (!version) throw new Error("No versioned assets/readme folder found");
	const files = (await readdir(resolve(source, version)))
		.filter((file) => file.endsWith("@2x.png"))
		.sort();
	if (!files.length) throw new Error(`No @2x.png screenshots in ${version}`);
	const destination = resolve(root, "src/content/assets/codex-overleaf");
	await mkdir(destination, { recursive: true });
	for (const file of files)
		await copyFile(
			resolve(source, version, file),
			resolve(destination, file.replace(/@2x\.png$/, ".png")),
		);
	await mkdir(resolve(root, "src/data"), { recursive: true });
	const manifest = {
		version: version.replace(/^v/, ""),
		files: files.map((file) => file.replace(/@2x\.png$/, ".png")),
	};
	await writeFile(
		resolve(root, "src/data/codex-overleaf-screenshots.json"),
		`${JSON.stringify(manifest, null, "\t")}\n`,
	);
	return manifest;
}

if (
	process.argv[1] &&
	resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	if (!process.argv[2])
		throw new Error(
			"Usage: pnpm sync:codex-overleaf /path/to/codex-overleaf-link",
		);
	const manifest = await syncAssets(process.argv[2]);
	console.log(
		`Synced ${manifest.files.length} screenshots from ${manifest.version}.`,
	);
}
