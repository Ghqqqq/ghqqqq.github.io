import { rememberPrint } from "./impression";
import { mountPlates } from "./plates";

function mountHome() {
	const html = document.documentElement;
	const clock = document.querySelector("[data-clock]")!;
	const format = new Intl.DateTimeFormat("en-GB", {
		timeZone: "Asia/Shanghai",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	});
	const tick = () => {
		clock.textContent = format.format(new Date());
	};
	tick();
	const timer = setInterval(tick, 1000);
	const fields = Array.from(
		document.querySelectorAll<HTMLDetailsElement>("[data-field]"),
	);
	const choices = Array.from(
		document.querySelectorAll<HTMLAnchorElement>("[data-to-field]"),
	);
	const compact = matchMedia("(max-width:860px)");
	const research = document.querySelector<HTMLElement>("#research")!;
	const summaries = fields.map((field) => field.querySelector("summary")!);
	const motion = () =>
		html.hasAttribute("data-paused") ? "instant" : "smooth";
	const destination = (summary: HTMLElement) => {
		if (!compact.matches) return research;
		const relative =
			summary.getBoundingClientRect().top -
			research.getBoundingClientRect().top;
		return relative > innerHeight * 0.42 ? summary : research;
	};
	// Closing a long preceding list can move the new heading above the
	// viewport. Reconcile native details anchoring before the next paint.
	summaries.forEach((summary, i) => {
		summary.addEventListener("click", () => {
			if (fields[i].open) return;
			requestAnimationFrame(() => {
				const top = summary.getBoundingClientRect().top;
				if (
					top < parseFloat(getComputedStyle(html).scrollPaddingTop) - 1 ||
					top > innerHeight * 0.55
				)
					destination(summary).scrollIntoView({
						behavior: "instant",
						block: "start",
					});
			});
		});
	});
	const followField = () => {
		const active = fields.find(
			(field) => `#field-${field.dataset.direction}` === location.hash,
		);
		if (!active) return;
		active.open = true;
		destination(active.querySelector("summary")!).scrollIntoView({
			behavior: "instant",
		});
	};
	followField();
	window.addEventListener("hashchange", followField);
	const select = (i: number) => {
		fields[i].open = true;
		const summary = summaries[i];
		summary.focus({ preventScroll: true });
		destination(summary).scrollIntoView({ behavior: motion() });
	};
	choices.forEach((a, i) => {
		a.onclick = (event) => {
			if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
				return;
			event.preventDefault();
			select(i);
		};
	});
	window.addEventListener("pagehide", (event) => {
		if (!event.persisted) clearInterval(timer);
	});
	return { fields, choices, select };
}

function mountTheme() {
	const html = document.documentElement;
	const theme = document.querySelector<HTMLButtonElement>(".theme")!;
	function apply(dark: boolean) {
		html.dataset.theme = dark ? "dark" : "light";
		theme.setAttribute("aria-pressed", String(dark));
		theme.title = dark ? "Light theme" : "Dark theme";
		document
			.querySelector('meta[name="theme-color"]')
			?.setAttribute("content", dark ? "#0c0d10" : "#f6f6f2");
	}
	apply(html.dataset.theme === "dark");
	theme.onclick = () => {
		apply(html.dataset.theme !== "dark");
		try {
			localStorage.setItem("homepage-theme", html.dataset.theme!);
		} catch {
			// Storage may be unavailable in a private browsing session.
		}
	};
	window.addEventListener("pageshow", (event) => {
		if (!event.persisted) return;
		try {
			apply(localStorage.getItem("homepage-theme") !== "light");
		} catch {
			// Keep the cached page's theme.
		}
	});
}

export function mount() {
	mountTheme();
	rememberPrint();
	mountPlates();
	const html = document.documentElement;
	const reduced = matchMedia("(prefers-reduced-motion: reduce)");
	const portrait = document.querySelector<HTMLDialogElement>("#robin-view")!;
	const logo = document.querySelector<HTMLButtonElement>(".robin-logo")!;
	logo.onclick = () => portrait.showModal();
	portrait.querySelector<HTMLButtonElement>("[data-close-robin]")!.onclick =
		() => portrait.close();
	portrait.addEventListener("click", (event) => {
		if (event.target === portrait) portrait.close();
	});
	if (new URLSearchParams(location.search).get("view") === "robin")
		portrait.showModal();
	portrait.addEventListener("close", () => {
		const url = new URL(location.href);
		if (url.searchParams.get("view") === "robin") {
			url.searchParams.delete("view");
			history.replaceState(history.state, "", url);
		}
	});
	const buttons = document.querySelectorAll<HTMLButtonElement>("[data-motion]");
	let pausePortrait: ((stop: boolean) => void) | undefined;
	let pauseViewer: ((stop: boolean) => void) | undefined;
	function setMotion(stop: boolean) {
		html.toggleAttribute("data-paused", stop);
		for (const button of buttons) {
			button.title = stop ? "Play motion" : "Pause motion";
			button.setAttribute("aria-label", button.title);
			button.setAttribute("aria-pressed", String(stop));
			button
				.querySelector("use")!
				.setAttribute("href", stop ? "#play" : "#pause");
		}
		pauseViewer?.(stop);
		pausePortrait?.(stop);
	}
	for (const button of buttons)
		button.onclick = () => setMotion(!html.hasAttribute("data-paused"));
	reduced.addEventListener("change", () => setMotion(reduced.matches));
	setMotion(reduced.matches);
	import("./portrait")
		.then(async ({ startPortrait }) => {
			pausePortrait = await startPortrait(portrait, logo);
		})
		.catch((error) => console.warn("Using the original portrait", error));
	if (!document.querySelector("[data-model]")) return;
	const { fields, choices, select } = mountHome();
	import("./viewer")
		.then(({ startViewer }) => {
			pauseViewer = startViewer(fields, choices, select, reduced, portrait);
		})
		.catch((error) => console.warn("Using the static index", error));
}
