# Projects field manuals

`src/pages/projects.astro` renders the ruled catalogue from the `projects` collection. `src/pages/projects/[project].astro` supplies every project with the same title block, specification, MDX body, navigation, and footer. The pages use `src/styles/project-manual.css`, keeping publication styling in `article.css` independent. Both themes retain the site's manuscript layer and its motion controls; the compact layout starts at 860px.

## Authoring

Add an MDX file in `src/content/projects/`. Its filename is the URL slug. Required frontmatter:

- `title`, `tagline`, and `kind` (the short title-block eyebrow).
- `description` for the catalogue and metadata; `summary` for the title block.
- `date` for ordering and the catalogue's month/year when no first GitHub release exists. Preserve the precision of known facts in visible text.
- `status: { value, label }`, used when there is no GitHub stable release.
- `spec`: ordered `{ label, value, href?, note? }` entries. Multiline values preserve line breaks.
- `links`: ordered `{ label, href }` records. The catalogue shows the first three; the title block shows all.

Optional fields: `image` for social metadata, `thumbnail`, `thumbnailAlt`, `thumbnailCaption`, `titleLines: [{ text, italic? }]` for deliberate title line breaks, `github: owner/repo`, and `screenshots: codex-overleaf`. Image paths are relative to the MDX file. Use meaningful alt text. Only add facts supported by the project source. BLOCK's technical record comes exclusively from its existing content, arXiv link and Hugging Face release link.

Use ordinary Markdown for short manuals. For richer pages, import components from `src/components/projects/`:

- `Plate`: `number`, `shots`, optional `title`, `summary`, `notes`, `experimental` (boolean or badge text), `id`, `screenshots`, and `priority`. Each shot is `{ src, alt, kind }`, where `kind` is `wide`, `panel`, or `page`. Figures have responsive Astro images, captions and full-size links. A titled plate adds marginal notes and pairs multiple shots on desktop.
- `ModesTable`: `modes: [{ mode, can, goesTo }]`, with column and row headers.
- `Schematic`: unique `id`, `title`, `description`, `number`, `caption`, and `diagram`. Nodes have IDs, labels, text lines and desktop/mobile `[x, y]` positions; edges reference node IDs and provide paths and optional label positions for each layout. `steps` supplies the numbered explanation. The default drawing areas are 1040×400 and 352×690; the Codex companion data demonstrates the seven-node layout.
- `Procedure`: unique `id`, `steps`, `command`, optional `note` and `prompt`. The command follows the first step. Copy uses the clipboard API; denial or unavailability selects the command and announces manual-copy instructions.
- `ReleaseLedger`: `repository`, matching frontmatter `github`. Shows monthly stable counts, stable releases grouped by minor version, total stable/pre-release counts, the newer pre-release channel, and its observation date.

Codex's README-derived prose and diagram geometry live in `src/content/projects/codex-overleaf.ts`; its MDX controls chapter structure. The source is the 2.6.0 README refresh. The install command intentionally uses `@latest`; screenshots can illustrate a newer pre-release interface.

## Build-time GitHub data

`src/lib/projects/github.mjs` is an independently testable loader. `src/lib/projects.ts` caches its promise by repository so the catalogue, spec sheet, image labels and ledger share one observation during the build. No GitHub requests run in a visitor's browser.

The loader reads repository stars and paginates releases in pages of 100, excluding drafts and deduplicating tags. A single five-second deadline covers every request and JSON response body. An unsuccessful response, invalid payload, network failure, timeout, or incomplete pagination discards all live results and uses the committed snapshot. There is also a 50-page safety bound. `GITHUB_TOKEN`, when present, is sent only to `api.github.com`; the deployment build step supplies the existing Actions token. Logs identify the repository, data source and date, never the token.

The latest stable is the most recently published stable release. The latest pre-release is displayed only when its date and semantic version are newer than the stable release. Stars and the ledger show the UTC build date for live results, or the stored date for fallback results, explicitly marked “snapshot.” Monthly bars are counts of stable releases, not usage metrics. Minor-version groups retain their first publication date, count and highest stable tag.

`src/data/project-github.json` stores snapshots by `owner/repo`: `{ stars, asOf, releases: [{ tag, date, prerelease }] }`. The initial Codex snapshot preserves all 109 source release records (87 stable, 22 pre-releases), plus 95 stars observed on 2026-10-20. Add a factual snapshot when enabling GitHub on a new project. Without one, an offline build omits unknown stars and release dates.

Force fallback without touching the network:

```sh
PROJECTS_GITHUB_OFFLINE=1 pnpm build
PROJECTS_GITHUB_OFFLINE=1 pnpm test
```

Tests inject responses, a clock, and failures into the pure loader. They do not require network access. Built-page tests also verify every snapshot ledger group when the build used fallback.

## Updating screenshots

Run from this worktree, passing a local checkout of Codex Overleaf Link:

```sh
pnpm sync:codex-overleaf /path/to/codex-overleaf-link
```

The script selects the highest semantic-version directory under `assets/readme/`, copies its `*@2x.png` files into `src/content/assets/codex-overleaf/` without `@2x`, and writes `src/data/codex-overleaf-screenshots.json`. It does not modify the source repository or delete existing images. Review any renamed or removed screenshots alongside the MDX companion imports. Commit the images and manifest together after owner review.

The page reads the manifest's version. It adds “pre-release” automatically when that version exceeds the latest stable release; the label disappears once the stable release catches up. The initial sync copied 12 screenshots from 2.6.0. Responsive WebP variants are generated by `astro:assets`, up to the actual source width; the original PNG remains available through each full-size link.

## Verification

Run `pnpm build && pnpm test`, and repeat with `PROJECTS_GITHUB_OFFLINE=1`. Run Biome on changed supported files. Browser evidence is saved under `output/playwright/projects-field-manual/`: three routes, two themes, desktop/tablet/mobile sizes, full pages and chapter viewports, Copy success and denial, and runtime/image/overflow checks. The reference is the owner-selected Field manual design; no comparison switches are shipped.
