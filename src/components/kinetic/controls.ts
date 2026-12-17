import { rememberPrint } from "./impression";
import { mountPlates } from "./plates";
import { mountPortrait } from "./portrait-controls";
import { shanghaiTime } from "./shanghai";

function mountHome() {
	const html = document.documentElement;
	const clock = document.querySelector("[data-clock]")!;
	let timer = 0;
	const tick = () => {
		const now = Date.now();
		const { hour, minute, second } = shanghaiTime(now);
		clock.textContent = [hour, minute, second]
			.map((v) => String(v).padStart(2, "0"))
			.join(":");
		clearTimeout(timer);
		timer = window.setTimeout(tick, 1000 - (now % 1000));
	};
	tick();
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) clearTimeout(timer);
		else tick();
	});
	window.addEventListener("pageshow", tick);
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
		if (!event.persisted) clearTimeout(timer);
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
	const { portrait, sync } = mountPortrait(() =>
		setMotion(!html.hasAttribute("data-paused")),
	);
	const buttons = document.querySelectorAll<HTMLButtonElement>("[data-motion]");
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
		sync(stop);
	}
	for (const button of buttons)
		button.onclick = () => setMotion(!html.hasAttribute("data-paused"));
	reduced.addEventListener("change", () => setMotion(reduced.matches));
	setMotion(reduced.matches);
	if (!document.querySelector("[data-model]")) return;
	const { fields, choices, select } = mountHome();
	import("./viewer")
		.then(({ startViewer }) => {
			pauseViewer = startViewer(fields, choices, select, reduced, portrait);
		})
		.catch((error) => console.warn("Using the static index", error));
}
