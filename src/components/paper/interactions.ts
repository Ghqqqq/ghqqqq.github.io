function publications(root: HTMLElement) {
	const topics = Array.from(
		document.querySelectorAll<HTMLAnchorElement>("[data-direction-link]"),
	);
	const items = Array.from(root.querySelectorAll<HTMLElement>(".work"));
	const content = items.map((item) =>
		[
			item.querySelector(".work-title")?.textContent,
			item.querySelector(".byline")?.textContent,
			item.querySelector(".work-meta")?.textContent,
			item.querySelector("[title]")?.getAttribute("title"),
		]
			.join(" ")
			.toLowerCase(),
	);
	const query = root.querySelector<HTMLInputElement>("[data-search]");
	const year = root.querySelector<HTMLSelectElement>("[data-year]");
	const summary = root.querySelector<HTMLElement>(".subset")!;
	const result = root.querySelector<HTMLElement>("[data-match-count]")!;
	const clear = root.querySelector<HTMLButtonElement>("[data-clear]")!;
	let active = "";
	function updateFilterAnchor() {
		const url = new URL(location.href);
		if (active) url.hash = `field-${active}`;
		else if (year?.value) url.hash = `year-${year.value}`;
		else if (/^#(field|year|ref)-/.test(url.hash)) url.hash = "";
		history.replaceState(history.state, "", url);
	}
	function filter() {
		const topic = topics.find((link) => link.dataset.directionLink === active);
		for (const link of topics) {
			if (link === topic) link.setAttribute("aria-current", "true");
			else link.removeAttribute("aria-current");
		}
		const words =
			query?.value.trim().toLowerCase().split(/\s+/).filter(Boolean) ?? [];
		let count = 0;
		items.forEach((item, i) => {
			item.hidden = !!(
				(active && active !== item.dataset.topic) ||
				(year?.value && item.dataset.yearNumber !== year.value) ||
				words.some((word) => !content[i].includes(word))
			);
			if (!item.hidden) count++;
		});
		summary.hidden = !(topic || words.length || year?.value);
		result.textContent =
			(topic ? `${topic.textContent} · ` : "") +
			(count
				? count + (count === 1 ? " paper" : " papers")
				: "No matching papers");
	}
	function reset() {
		active = "";
		if (query) query.value = "";
		if (year) year.value = "";
		filter();
	}
	for (const link of topics) {
		link.addEventListener("click", (event) => {
			if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
				return;
			event.preventDefault();
			active =
				active === link.dataset.directionLink
					? ""
					: link.dataset.directionLink!;
			filter();
			updateFilterAnchor();
			if (innerWidth < 700)
				document.querySelector("#research")?.scrollIntoView({ block: "start" });
		});
	}
	query?.addEventListener("input", filter);
	year?.addEventListener("change", () => {
		filter();
		updateFilterAnchor();
	});
	clear.onclick = () => {
		const previous = topics.find(
			(link) => link.dataset.directionLink === active,
		);
		reset();
		updateFilterAnchor();
		(query ?? previous)?.focus({ preventScroll: true });
	};
	root.querySelector(".archive-tools")?.removeAttribute("hidden");
	function showReference() {
		const target = document.getElementById(location.hash.slice(1));
		if (target?.dataset.directionLink) {
			active = target.dataset.directionLink;
			filter();
			document.getElementById("research")?.scrollIntoView({ block: "start" });
			return;
		}
		if (year && target?.matches("time[id^='year-']")) {
			year.value = target.getAttribute("datetime")!;
			filter();
			root.scrollIntoView({ block: "start" });
			return;
		}
		if (!target?.matches(".work")) return;
		if (target.hidden) reset();
		target.scrollIntoView({ block: "center" });
		target.focus({ preventScroll: true });
	}
	root.querySelectorAll<HTMLAnchorElement>(".cross-ref").forEach((link) => {
		link.addEventListener("click", (event) => {
			if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey)
				return;
			if (
				link.pathname === location.pathname &&
				document.getElementById(link.hash.slice(1))?.hidden
			)
				reset();
		});
	});
	window.addEventListener("hashchange", showReference);
	window.addEventListener("pageshow", filter);
	filter();
	if (location.hash) showReference();
}

function citations() {
	for (const button of document.querySelectorAll<HTMLButtonElement>(
		"[data-copy-bib]",
	)) {
		const box = button.closest(".bib-body")!;
		const status = box.querySelector<HTMLElement>("[role=status]")!;
		const code = box.querySelector("pre")!;
		let timer = 0;
		const details = button.closest("details")!;
		details.addEventListener("toggle", () => {
			if (!details.open) return;
			const rect = box.getBoundingClientRect();
			if (rect.bottom > innerHeight && rect.top > innerHeight * 0.48)
				details.querySelector("summary")!.scrollIntoView({ block: "center" });
		});
		button.hidden = false;
		button.onclick = async () => {
			clearTimeout(timer);
			try {
				await navigator.clipboard.writeText(code.textContent!);
				button.dataset.copied = "";
				status.textContent = "Citation copied";
			} catch {
				const range = document.createRange();
				range.selectNodeContents(code);
				const selection = window.getSelection();
				selection?.removeAllRanges();
				selection?.addRange(range);
				status.textContent = "Citation selected";
			}
			button.title = status.textContent;
			timer = window.setTimeout(() => {
				delete button.dataset.copied;
				status.textContent = "";
				button.title = "Copy BibTeX";
			}, 1800);
		};
	}
}

export function enhancePaper() {
	const toggle = document.querySelector<HTMLButtonElement>(
		"[data-theme-switch]",
	)!;
	function theme(dark: boolean) {
		document.documentElement.dataset.theme = dark ? "dark" : "light";
		toggle.setAttribute("aria-pressed", String(dark));
		toggle.title = dark ? "Light mode" : "Dark mode";
		toggle.setAttribute("aria-label", toggle.title);
	}
	toggle.hidden = false;
	theme(document.documentElement.dataset.theme === "dark");
	toggle.onclick = () => {
		theme(document.documentElement.dataset.theme !== "dark");
		try {
			localStorage.setItem(
				"paper-theme",
				document.documentElement.dataset.theme!,
			);
		} catch {}
	};
	const print = document.querySelector<HTMLButtonElement>("[data-print-page]")!;
	print.hidden = false;
	print.onclick = () => window.print();
	const list = document.querySelector<HTMLElement>("[data-works]");
	if (list) publications(list);
	citations();
}
