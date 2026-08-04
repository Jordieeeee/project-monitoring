"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import {
	applyTheme,
	isThemeChoice,
	nextTheme,
	THEME_LABELS,
	THEME_STORAGE_KEY,
	type ThemeChoice,
} from "@/lib/theme";

const ICONS: Record<ThemeChoice, typeof Sun> = {
	system: Monitor,
	light: Sun,
	dark: Moon,
};

/** Fired on this tab when the choice changes; `storage` covers the others. */
const THEME_EVENT = "twd-theme-change";

function subscribe(onChange: () => void): () => void {
	window.addEventListener(THEME_EVENT, onChange);
	window.addEventListener("storage", onChange);
	return () => {
		window.removeEventListener(THEME_EVENT, onChange);
		window.removeEventListener("storage", onChange);
	};
}

function getSnapshot(): ThemeChoice {
	const stored = localStorage.getItem(THEME_STORAGE_KEY);
	return isThemeChoice(stored) ? stored : "system";
}

/**
 * The server cannot know the stored choice, so it renders nothing and the
 * first client snapshot fills it in. Guessing here would draw the wrong icon
 * and correct it a frame later — a visible flicker in the header.
 */
function getServerSnapshot(): null {
	return null;
}

/**
 * One control, cycling System → Light → Dark.
 *
 * A three-state cycle rather than a two-state switch because "follow the
 * operating system" is the default, and someone who turns dark on for one
 * evening still needs a way back to it.
 *
 * The page theme itself is applied before first paint by `THEME_BOOTSTRAP` in
 * the root layout; this component only reads and writes the choice.
 */
export function ThemeToggle() {
	const choice = useSyncExternalStore(
		subscribe,
		getSnapshot,
		getServerSnapshot,
	);

	// Following the system means following it as it changes — a laptop that
	// switches to dark at sunset has to take the page with it.
	useEffect(() => {
		if (choice !== "system") return;
		const query = window.matchMedia("(prefers-color-scheme: dark)");
		const sync = () => applyTheme("system");
		query.addEventListener("change", sync);
		return () => query.removeEventListener("change", sync);
	}, [choice]);

	if (choice === null) {
		// Same footprint as the button, so the header never reflows.
		return <div className="size-9" aria-hidden="true" />;
	}

	const Icon = ICONS[choice];
	const upcoming = nextTheme(choice);

	return (
		<Button
			variant="ghost"
			size="icon"
			onClick={() => {
				localStorage.setItem(THEME_STORAGE_KEY, upcoming);
				applyTheme(upcoming);
				window.dispatchEvent(new Event(THEME_EVENT));
			}}
			aria-label={`Appearance: ${THEME_LABELS[choice]}. Switch to ${THEME_LABELS[upcoming].toLowerCase()}.`}
			title={`Appearance: ${THEME_LABELS[choice]}`}
		>
			<Icon aria-hidden="true" />
		</Button>
	);
}
