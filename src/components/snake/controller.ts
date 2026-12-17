import type { Drawing, Renderer, Skin } from "./board";
import type { Direction, Game, Pace } from "./game";

const keys: Record<string, Direction> = {
	ArrowUp: "up",
	ArrowDown: "down",
	ArrowLeft: "left",
	ArrowRight: "right",
	w: "up",
	a: "left",
	s: "down",
	d: "right",
};
const storage = "hg:snake:";
const transient = new Map<string, string>();

function stored(key: string) {
	if (transient.has(key)) return transient.get(key)!;
	try {
		return localStorage.getItem(storage + key);
	} catch {
		return null;
	}
}
function save(key: string, value: string) {
	try {
		localStorage.setItem(storage + key, value);
		transient.delete(key);
	} catch {
		transient.set(key, value);
	}
}

function chimes() {
	let context: AudioContext | undefined;
	return {
		unlock() {
			if (!window.AudioContext) return;
			try {
				context ??= new AudioContext();
			} catch {
				return;
			}
			if (context.state === "suspended") void context.resume().catch(() => {});
		},
		sound(notes: number[]) {
			const audio = context;
			if (!audio || audio.state !== "running") return;
			notes.forEach((note, i) => {
				const start = audio.currentTime + i * 0.069;
				const tone = audio.createOscillator();
				const gain = audio.createGain();
				tone.type = "sine";
				tone.frequency.value = note;
				gain.gain.setValueAtTime(0.0001, start);
				gain.gain.exponentialRampToValueAtTime(0.082, start + 0.009);
				gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
				tone.connect(gain).connect(audio.destination);
				tone.start(start);
				tone.stop(start + 0.19);
			});
		},
		dispose() {
			void context?.close().catch(() => {});
			context = undefined;
		},
	};
}

export function mountSnake() {
	const dialog =
		document.querySelector<HTMLDialogElement>("#snake-board-wrap")!;
	const trigger = document.querySelector<HTMLButtonElement>("#snake-trigger")!;
	const board = dialog.querySelector<HTMLElement>("#snake-board")!;
	const canvas = board.querySelector<HTMLCanvasElement>("[data-field-art]")!;
	const host = board.querySelector<HTMLElement>(".sg-model")!;
	const score = dialog.querySelector<HTMLElement>("[data-score]")!;
	const scoreName = dialog.querySelector<HTMLElement>("[data-score-name]")!;
	const record = dialog.querySelector<HTMLElement>("[data-best]")!;
	const status = dialog.querySelector<HTMLElement>(".sg-live")!;
	const progress = dialog.querySelector<HTMLElement>(".sg-progress")!;
	const marks = [...progress.querySelectorAll("i")];
	const play = dialog.querySelector<HTMLButtonElement>("[data-play]")!;
	const demo = dialog.querySelector<HTMLButtonElement>("[data-demo]")!;
	const reset = dialog.querySelector<HTMLButtonElement>("[data-reset-snake]")!;
	const sound = dialog.querySelector<HTMLButtonElement>("[data-sound]")!;
	const exit = dialog.querySelector<HTMLButtonElement>("[data-exit]")!;
	const overlay = dialog.querySelector<HTMLElement>(".sg-outcome")!;
	const replay = dialog.querySelector<HTMLButtonElement>("[data-replay]")!;
	const speeds = [...dialog.querySelectorAll<HTMLButtonElement>("[data-pace]")];
	const reduced = matchMedia("(prefers-reduced-motion:reduce)");
	const audio = chimes();
	let audible = stored("sound") === "on";
	let game: Game;
	let Engine: typeof Game;
	let art: typeof import("./board");
	let renderer: Renderer | undefined;
	let skin: Skin;
	let best = 0;
	let improved = false;
	let frame = 0,
		last = 0,
		elapsed = 0,
		animationTime = 0,
		flash = 0;
	let pending: "apple" | "star" | null = null;
	let ticket = 0;
	let lastSize = "";
	let origin: { x: number; y: number; id: number } | null = null;
	let returnTarget: HTMLElement | null = null;
	const sprite = (button: HTMLButtonElement, icon: string) =>
		button.querySelector("use")!.setAttribute("href", `#sg-${icon}`);
	const readBest = () =>
		Math.min(
			999,
			Math.max(0, Math.floor(Number(stored(`best:${game.pace}`)) || 0)),
		);
	const pad = (n: number) => String(n).padStart(3, "0");
	const portrait = () => innerWidth < innerHeight && innerWidth < 860;
	const input = () => {
		if (audible) audio.unlock();
	};
	const tones = (notes: number[]) => {
		if (audible && !game.demo) audio.sound(notes);
	};
	function ui() {
		if (!game) return;
		const running = game.phase === "running";
		const paused = game.phase === "paused";
		const label = running ? "Pause" : paused ? "Resume" : "Play";
		dialog.dataset.phase = game.phase;
		dialog.toggleAttribute("data-demoing", game.demo);
		play.querySelector("span")!.textContent = label;
		sprite(play, running ? "pause" : "play");
		play.title = label;
		play.hidden = game.finished;
		reset.disabled = game.phase === "ready";
		demo.setAttribute("aria-pressed", String(game.demo));
		demo.title = game.demo ? "Stop demo" : "Watch autoplay";
		demo.setAttribute("aria-label", demo.title);
		demo.disabled = !game.demo && (running || paused);
		const soundAction = audible ? "Mute sound" : "Enable sound";
		sound.setAttribute("aria-pressed", String(audible));
		sound.setAttribute("aria-label", soundAction);
		sound.title = soundAction;
		sprite(sound, audible ? "audio" : "mute");
		for (const button of speeds) {
			button.setAttribute(
				"aria-pressed",
				String(game.pace === button.dataset.pace),
			);
			button.disabled = running || paused;
		}
		scoreName.textContent = game.demo ? "Demo" : "Score";
		score.textContent = pad(game.points);
		record.textContent = pad(best);
		marks.forEach((mark, i) => {
			mark.toggleAttribute("data-active", i < game.eaten % 5);
		});
		progress.toggleAttribute("data-star", game.bonus);
		progress.setAttribute(
			"aria-label",
			paused
				? "Paused"
				: game.bonus
					? "Gold star available"
					: `${game.eaten % 5} of 5 collected`,
		);
		const ended = overlay.hidden && game.finished;
		overlay.hidden = !game.finished;
		if (game.finished) {
			dialog.querySelector("[data-result-title]")!.textContent =
				game.phase === "won" ? "Perfect run." : "Game over.";
			dialog.querySelector("[data-result]")!.textContent =
				(improved
					? "New best · "
					: best === game.points && best > 0
						? "Best matched · "
						: "Score · ") + pad(game.points);
			if (ended) replay.focus({ preventScroll: true });
		}
		status.textContent = game.demo
			? "Demo"
			: `${game.phase}. Score ${game.points}. Best ${best}.`;
	}
	function render() {
		if (!game || !renderer || !dialog.open) return;
		const fraction =
			reduced.matches || game.finished ? 1 : Math.min(1, elapsed / game.period);
		const state: Drawing = art.pose(
			game,
			fraction,
			reduced.matches ? 0 : animationTime,
			reduced.matches ? 0 : flash,
		);
		if (pending) {
			if (fraction < 0.21 && game.phase === "running") {
				state.target = {
					x: game.head.x + 0.5,
					y: game.head.y + 0.5,
					scale: 1 - fraction * 2,
					angle: 0,
				};
				state.bonus = pending === "star";
			} else {
				flash = 1;
				tones(pending === "star" ? [784, 988, 1175, 1568] : [659, 988]);
				pending = null;
				ui();
			}
		}
		renderer.draw(state);
	}
	function resize() {
		if (!game || !dialog.open || !renderer) return;
		const w = board.clientWidth,
			h = board.clientHeight;
		if (w < 1 || h < 1) return;
		const ratio = Math.min(
			3,
			window.devicePixelRatio || 1,
			Math.sqrt(3100000 / (w * h)),
		);
		const key = [w, h, ratio, skin, game.width, game.height].join(":");
		if (lastSize === key) return;
		lastSize = key;
		canvas.width = Math.round(w * ratio);
		canvas.height = Math.round(h * ratio);
		art.engrave(canvas, game, skin);
		renderer.size(w, h, ratio);
		render();
	}
	const observer = new ResizeObserver(resize);
	function wake() {
		if (!frame && dialog.open && !document.hidden)
			frame = requestAnimationFrame(draw);
	}
	function draw(now: number) {
		frame = 0;
		if (!dialog.open || document.hidden || !game) return;
		const dt = last ? Math.min(Math.max(0, now - last), game.period) : 0;
		if (game.phase === "ready" && last && dt < 1000 / 24) {
			wake();
			return;
		}
		last = now;
		animationTime += dt / 1000;
		if (game.phase === "running") {
			elapsed += dt;
			flash = Math.max(0, flash - dt / 225);
			if (elapsed >= game.period) {
				elapsed -= game.period;
				const before = game.points;
				const star = game.bonus;
				game.step();
				if (game.points > before) {
					if (!game.demo && game.points > Math.max(best, readBest())) {
						improved = true;
						best = game.points;
						save(`best:${game.pace}`, String(best));
					}
					pending = star ? "star" : "apple";
				}
				if (game.finished) {
					if (game.demo) {
						game.autoplay();
						elapsed = 0;
						flash = 0;
						pending = null;
					} else
						tones(
							game.fruit === null ? [523, 659, 784, 1047] : [294, 220, 147],
						);
					ui();
				}
			}
		}
		render();
		if (
			game.phase === "running" ||
			(game.phase === "ready" && !reduced.matches)
		)
			wake();
	}
	function pause() {
		if (game?.phase !== "running") return;
		game.pause();
		pending = null;
		last = 0;
		origin = null;
		ui();
		render();
	}
	function restart() {
		const resized = game.height > game.width !== portrait();
		if (resized) game = new Engine(portrait(), game.pace);
		else game.reset();
		pending = null;
		elapsed = last = flash = 0;
		best = readBest();
		improved = false;
		if (resized) void prepareBoard();
		ui();
		render();
		wake();
	}
	function start() {
		if (!game) return;
		if (game.finished) restart();
		input();
		game.play();
		last = 0;
		ui();
		wake();
	}
	function changePlay() {
		if (!game) return;
		if (game.phase === "running") {
			pause();
			tones([440, 330]);
		} else start();
	}
	function steer(dir: Direction) {
		if (!game || game.finished) return;
		if (game.phase !== "running" || game.demo) {
			input();
			last = 0;
		}
		const state = game.phase,
			demo = game.demo;
		game.steer(dir);
		if (state !== game.phase || demo !== game.demo) ui();
		wake();
	}

	// Keep the engine and both renderers off the normal reading path.
	async function open() {
		if (dialog.open || document.querySelector("dialog[open]")) return;
		const id = ++ticket;
		returnTarget =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
		trigger.setAttribute("aria-expanded", "true");
		dialog.toggleAttribute(
			"data-portrait",
			game ? game.height > game.width : portrait(),
		);
		dialog.showModal();
		const modules = await Promise.all([
			import("./game"),
			import("./board"),
		]).catch(() => null);
		if (!dialog.open || ticket !== id) return;
		if (!modules) {
			dialog.close();
			trigger.title = "Game unavailable. Retry";
			return;
		}
		trigger.title = "Play Snake";
		const [engine, boardArt] = modules;
		art = boardArt;
		Engine = engine.Game;
		const pace = stored("pace");
		game ??= new Engine(
			portrait(),
			pace === "chill" || pace === "rush" ? pace : "classic",
		);
		if (game.phase === "ready" && game.height > game.width !== portrait())
			game = new Engine(portrait(), game.pace);
		await prepareBoard();
	}
	async function prepareBoard() {
		const id = ++ticket;
		dialog.toggleAttribute("data-portrait", game.height > game.width);
		dialog.style.setProperty("--sg-ratio", String(game.width / game.height));
		best = readBest();
		skin =
			dialog.dataset.edition === "atlas"
				? "atlas"
				: document.documentElement.dataset.theme === "light"
					? "paper"
					: "ink";
		last = 0;
		ui();
		function fallback() {
			if (!dialog.open || ticket !== id) return;
			renderer?.dispose();
			renderer = art.flatRenderer(host, game, skin);
			host.dataset.render = "flat";
			lastSize = "";
			resize();
		}
		fallback();
		observer.observe(board);
		wake();
		try {
			const { modelRenderer } = await import("./model");
			if (!dialog.open || id !== ticket) return;
			const model = modelRenderer(host, game, skin, fallback);
			if (!model) return;
			renderer?.dispose();
			renderer = model;
			host.dataset.render = "model";
			lastSize = "";
			resize();
		} catch {
			fallback();
		}
	}
	function cleanup() {
		if (dialog.open) return;
		ticket++;
		pause();
		cancelAnimationFrame(frame);
		frame = 0;
		observer.disconnect();
		renderer?.dispose();
		renderer = undefined;
		delete host.dataset.render;
		lastSize = "";
		origin = null;
		audio.dispose();
		trigger.setAttribute("aria-expanded", "false");
		const url = new URL(location.href);
		if (url.searchParams.get("view") === "snake") {
			url.searchParams.delete("view");
			history.replaceState(history.state, "", url);
		}
		returnTarget?.focus({ preventScroll: true });
	}
	trigger.onclick = open;
	dialog.addEventListener("close", cleanup);
	exit.onclick = () => dialog.close();
	play.onclick = changePlay;
	reset.onclick = () => {
		if (game) restart();
	};
	replay.onclick = () => {
		start();
		board.focus({ preventScroll: true });
	};
	sound.onclick = () => {
		if (!game) return;
		audible = !audible;
		save("sound", audible ? "on" : "off");
		if (audible) {
			input();
			audio.sound([659, 988]);
		} else audio.dispose();
		ui();
	};
	demo.onclick = () => {
		if (!game) return;
		if (game.demo) return restart();
		if (game.height > game.width !== portrait()) restart();
		improved = false;
		game.autoplay();
		elapsed = last = flash = 0;
		pending = null;
		ui();
		wake();
	};
	for (const button of speeds)
		button.onclick = () => {
			if (!game || button.disabled) return;
			game.pace = button.dataset.pace as Pace;
			save("pace", game.pace);
			restart();
		};
	dialog.addEventListener("keydown", (event) => {
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
		if (key === "Escape") {
			event.stopPropagation();
			return;
		}
		const direction = keys[key];
		const space = event.code === "Space" || key === " ";
		const enter = key === "Enter" && event.target === board;
		if (
			space &&
			event.target instanceof HTMLButtonElement &&
			event.target !== play &&
			event.target.matches(":focus-visible")
		)
			return;
		if (!direction && !space && !enter) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.repeat) return;
		if (direction) steer(direction);
		else changePlay();
	});
	for (const button of dialog.querySelectorAll<HTMLButtonElement>(
		"[data-turn]",
	)) {
		const dir = button.dataset.turn as Direction;
		button.addEventListener("pointerdown", (e) => {
			if (e.button !== 0 || !e.isPrimary) return;
			e.preventDefault();
			steer(dir);
		});
		button.onclick = (e) => {
			if (e.detail === 0) steer(dir);
		};
	}
	board.addEventListener("pointerdown", (e) => {
		if (e.button !== 0 || !e.isPrimary || game?.finished || e.target !== board)
			return;
		board.setPointerCapture(e.pointerId);
		origin = { id: e.pointerId, x: e.clientX, y: e.clientY };
	});
	board.addEventListener("pointermove", (e) => {
		if (!origin || origin.id !== e.pointerId || !game) return;
		const x = e.clientX - origin.x,
			y = e.clientY - origin.y;
		if (
			Math.max(Math.abs(x), Math.abs(y)) <
			Math.max(12, (board.clientWidth / game.width) * 0.52)
		)
			return;
		steer(
			Math.abs(x) > Math.abs(y)
				? x > 0
					? "right"
					: "left"
				: y > 0
					? "down"
					: "up",
		);
		origin = { id: e.pointerId, x: e.clientX, y: e.clientY };
	});
	board.addEventListener("lostpointercapture", () => {
		origin = null;
	});
	window.addEventListener("blur", pause);
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) pause();
		else if (dialog.open) wake();
	});
	window.addEventListener("pagehide", pause);
	window.addEventListener("storage", (event) => {
		if (game && event.key === `${storage}best:${game.pace}`) {
			best = readBest();
			if (dialog.open) ui();
		}
	});
	window.addEventListener("resize", () => {
		if (!game || !dialog.open) return;
		if (game.height > game.width !== portrait()) {
			if (game.phase === "ready") return restart();
			if (game.phase === "running" && !game.demo) pause();
		}
		resize();
	});
	if (new URLSearchParams(location.search).get("view") === "snake") void open();
}
