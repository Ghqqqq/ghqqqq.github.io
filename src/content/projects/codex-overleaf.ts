// Source: codex-overleaf-link README, 2.6.0 interface refresh.
import activity from "../assets/codex-overleaf/activity.png";
import compileCard from "../assets/codex-overleaf/compile-card.png";
import compileDraft from "../assets/codex-overleaf/compile-draft.png";
import context from "../assets/codex-overleaf/context.png";
import contextWindow from "../assets/codex-overleaf/context-window.png";
import overview from "../assets/codex-overleaf/overview.png";
import providers from "../assets/codex-overleaf/providers.png";
import review from "../assets/codex-overleaf/review.png";
import selection from "../assets/codex-overleaf/selection.png";
import slashMenu from "../assets/codex-overleaf/slash-menu.png";
import subagent from "../assets/codex-overleaf/subagent.png";
import writingStyle from "../assets/codex-overleaf/writing-style.png";

export type Shot = {
	src: ImageMetadata;
	alt: string;
	/** wide = full Overleaf window (3456×1734); panel = side-panel crop (680 wide); page = settings page (1880×1320). */
	kind: "wide" | "panel" | "page";
};

export const install = {
	command: "npm exec --yes codex-overleaf-link@latest -- install-managed",
	note: "The installer sets up the native host and a managed copy of the extension, then prints the extension's folder.",
	codexPrompt:
		"Install Codex Overleaf Link on this computer. Follow the install steps in https://github.com/Ghqqqq/codex-overleaf-link, then tell me what I still need to do in Chrome.",
	steps: [
		"Run the installer (or ask Codex in a terminal to install it).",
		"In chrome://extensions, turn on Developer mode, click Load unpacked and pick the printed extension folder.",
		"Open an Overleaf project; the panel appears on the right.",
	],
};

export const modes = [
	{
		mode: "Ask",
		can: "read the project",
		goesTo: "nowhere; Overleaf is not touched",
	},
	{ mode: "Auto", can: "read and edit", goesTo: "Overleaf, in Editing mode" },
	{
		mode: "Auto + Track",
		can: "read and edit",
		goesTo: "Overleaf, as tracked changes",
	},
];

export const hero: Shot = {
	src: overview,
	alt: "The Codex panel next to the editor and PDF in the Overleaf example project",
	kind: "wide",
};

export const features: {
	id: string;
	title: string;
	experimental?: boolean;
	summary: string;
	points: string[];
	shots: Shot[];
}[] = [
	{
		id: "review",
		title: "Ask, Auto and Track",
		summary:
			"With Track on, each rewritten sentence becomes one tracked change and small fixes stay word-level, so the Review panel reads like edits made by hand. Accept changes accepts the run's own tracked changes; Undo changes restores the files the run wrote and removes the files it created, also after a page reload.",
		points: [
			"Auto doesn't ask before each edit, but deleting files and adding or replacing images and PDFs always ask first.",
			"If a file is edited again after the run, Undo stops at that file instead of overwriting it.",
			"Cancel stops a run; files already written stay and can still be undone.",
			"Track Changes depends on the project owner’s Overleaf plan. When it isn’t available, the panel asks before the run whether to write without tracking.",
		],
		shots: [
			{
				src: review,
				alt: "A tracked change in Overleaf's Review panel, with Accept changes and Undo changes on the run card",
				kind: "wide",
			},
		],
	},
	{
		id: "context",
		title: "Context",
		summary:
			"Attach project files with @ or +, add @compile-log for a compile problem, or select lines in the editor and choose Add to Chat to reference them as a range such as main.tex:22-24. Edit Selection limits the edit to the selected text.",
		points: [
			"PDFs and images can be attached for Codex to read; they are never added to the project.",
			"The line above the composer shows what Codex will read next: the current file, the selected files, or the whole project.",
			"Up to five project files stay attached across turns.",
		],
		shots: [
			{
				src: selection,
				alt: "Lines selected in the editor, with the Add to Chat and Edit Selection toolbar",
				kind: "panel",
			},
			{
				src: context,
				alt: "Two files and a line range attached to the composer",
				kind: "panel",
			},
		],
	},
	{
		id: "timeline",
		title: "Run timeline and subagents",
		summary:
			"Each run keeps its steps and its answer together. Expand the timeline to see what Codex read, ran and changed. With Parallel Subagents on (experimental), the main agent can hand work to readers and workers that run alongside it.",
		points: [
			"Open a subagent to read its conversation, then go back to the main task.",
		],
		shots: [
			{
				src: activity,
				alt: "A run timeline with two subagents",
				kind: "panel",
			},
			{
				src: subagent,
				alt: "A subagent's read-only conversation",
				kind: "panel",
			},
		],
	},
	{
		id: "context-window",
		title: "Context window",
		summary:
			"The ring beside the model shows how full the conversation's context window is. Open it to see the latest input, cached input and output, or to compact the conversation; /compact does the same.",
		points: [],
		shots: [
			{
				src: contextWindow,
				alt: "Context window usage beside the model",
				kind: "panel",
			},
			{
				src: slashMenu,
				alt: "Typing / opens the command and skill menu, with /compact first",
				kind: "panel",
			},
		],
	},
	{
		id: "compile",
		title: "Results and compile check",
		summary:
			"Every run ends with a short result. If a run doesn't go as planned, its card names the cause, what it means for the document, and a next step: Didn't finish, Partly written, Not written, or Check Overleaf.",
		points: [
			"If you or a collaborator edit a file while Codex works, Codex's patch is moved around your edit, and Undo keeps it.",
			"With Auto compile on, Overleaf recompiles after the write; errors from that compile's log are listed on the card, and the fix button drafts a request with @compile-log.",
		],
		shots: [
			{
				src: compileCard,
				alt: "A compile error on the run card, with a Fix 1 compile error button",
				kind: "panel",
			},
			{
				src: compileDraft,
				alt: "A fix request with @compile-log drafted in the composer",
				kind: "panel",
			},
		],
	},
	{
		id: "style",
		title: "Write in My Style",
		experimental: true,
		summary:
			"Builds a writing-style skill from Overleaf projects and PDFs you choose. The style guides phrasing, rhythm, structure and tone; facts, results and citations still come from your project.",
		points: [
			"Settings → This project → Writing: pick reference projects or text-based PDFs, generate the style and turn it on.",
		],
		shots: [
			{ src: writingStyle, alt: "The Writing page in Settings", kind: "page" },
		],
	},
	{
		id: "providers",
		title: "Models and providers",
		experimental: true,
		summary:
			"The panel uses the local Codex CLI's models by default; choose the model and reasoning level in the composer. Other endpoints can be added under Settings → All projects → Models & connections, with shortcuts for OpenAI-compatible and Anthropic-compatible APIs, Kimi, GLM and DeepSeek.",
		points: [],
		shots: [
			{
				src: providers,
				alt: "Provider shortcuts in Models & connections",
				kind: "page",
			},
		],
	},
];

/** From the README's "How it works" diagram and steps. */
export const howItWorks = {
	nodes: [
		{ id: "O", label: "Overleaf project and editor" },
		{ id: "P", label: "Page bridge" },
		{ id: "C", label: "Panel and content runtime" },
		{ id: "B", label: "Extension service worker" },
		{ id: "N", label: "Native host, Node" },
		{ id: "M", label: "Project mirror and baseline" },
		{ id: "A", label: "codex app-server" },
	],
	edges: [
		{ from: "O", to: "P", both: true },
		{ from: "P", to: "C", both: true },
		{ from: "C", to: "B", both: true },
		{ from: "B", to: "N", both: true, label: "Native Messaging over stdio" },
		{ from: "N", to: "M", both: true },
		{ from: "N", to: "A", both: true, label: "JSON-RPC over stdio" },
		{ from: "A", to: "M", both: false, label: "reads and edits" },
	],
	steps: [
		"When you send a task, the extension saves the run's settings and syncs the project into a local mirror, or reuses the mirror if it is still current.",
		"The native host starts codex app-server on the mirror, with a Codex home of its own.",
		"When Codex is done, the host compares the mirror with its baseline and turns the differences into text patches and file transfers. An Ask run ends here.",
		"In Auto, the extension writes each patch through the Overleaf editor, after checking the project, path rules, edit mode and expected text, and shifting the patch past edits made elsewhere since the run started.",
		"It then records the undo point, confirms the save, refreshes the mirror and, if Auto compile is on, recompiles.",
	],
};

const lines: Record<string, string[]> = {
	O: ["Overleaf project", "and editor"],
	P: ["Page bridge"],
	C: ["Panel and", "content runtime"],
	B: ["Extension", "service worker"],
	N: ["Native host, Node"],
	M: ["Project mirror", "and baseline"],
	A: ["codex app-server"],
};
const desktop: Record<string, [number, number]> = {
	O: [20, 36],
	P: [280, 36],
	C: [540, 36],
	B: [800, 36],
	N: [800, 244],
	A: [410, 244],
	M: [20, 244],
};
const mobile: Record<string, [number, number]> = {
	O: [46, 12],
	P: [46, 104],
	C: [46, 196],
	B: [46, 288],
	N: [46, 398],
	A: [46, 508],
	M: [46, 618],
};
const desktopPaths = [
	"M242 68H278",
	"M502 68H538",
	"M762 68H798",
	"M910 102V242",
	"M910 310V368H130V310",
	"M798 276H632",
	"M408 276H242",
];
const mobilePaths = [
	"M176 62V102",
	"M176 154V194",
	"M176 246V286",
	"M176 338V396",
	"M44 422H14V642H44",
	"M176 448V506",
	"M176 558V616",
];
const desktopLabels: Record<number, [number, number]> = {
	3: [890, 166],
	5: [715, 256],
	6: [325, 256],
};
const mobileLabels: Record<number, [number, number]> = {
	3: [176, 369],
	5: [176, 479],
	6: [176, 589],
};
export const schematic = {
	nodes: howItWorks.nodes.map((node) => ({
		...node,
		lines: lines[node.id],
		desktop: desktop[node.id],
		mobile: mobile[node.id],
	})),
	edges: howItWorks.edges.map((edge, index) => ({
		...edge,
		desktopPath: desktopPaths[index],
		mobilePath: mobilePaths[index],
		desktopLabelAnchor: index === 3 ? "end" : "middle",
		desktopLabel: desktopLabels[index],
		mobileLabel: mobileLabels[index],
	})),
	steps: howItWorks.steps,
};
