export function mountPortrait(toggleMotion: () => void) {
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
	const motion = portrait.querySelector<HTMLButtonElement>(
		"[data-robin-motion]",
	)!;
	motion.onclick = toggleMotion;
	let stopped = false;
	let pause: ((stop: boolean) => void) | undefined;
	import("./portrait")
		.then(async ({ startPortrait }) => {
			pause = await startPortrait(portrait, logo);
			if (stopped) pause?.(true);
		})
		.catch((error) => console.warn("Using the original portrait", error));
	return {
		portrait,
		sync(stop: boolean) {
			motion.title = stop ? "Play motion" : "Pause motion";
			motion.setAttribute("aria-label", motion.title);
			motion.setAttribute("aria-pressed", String(stop));
			if (stop !== stopped) pause?.(stop);
			stopped = stop;
		},
	};
}
