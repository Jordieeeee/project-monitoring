/**
 * Light and dark appearance.
 *
 * The token set in `app/globals.css` has always defined both themes, but
 * nothing ever applied the `.dark` class, so half of it was dead code. This
 * module is the one definition of how the choice is stored and applied, shared
 * by the pre-paint bootstrap script and the toggle in the app shell.
 *
 * Pure and client-safe: no database, no secrets, no server imports.
 *
 * "System" is the default and a first-class choice, not just an initial value —
 * a user who turns dark on for the evening still needs a way back to following
 * the operating system.
 */

export const THEME_CHOICES = ["system", "light", "dark"] as const;

export type ThemeChoice = (typeof THEME_CHOICES)[number];

/** localStorage key. Read by the bootstrap script, so it is a literal there. */
export const THEME_STORAGE_KEY = "twd-theme";

export const THEME_LABELS: Record<ThemeChoice, string> = {
	system: "System",
	light: "Light",
	dark: "Dark",
};

export function isThemeChoice(value: unknown): value is ThemeChoice {
	return (
		typeof value === "string" &&
		(THEME_CHOICES as readonly string[]).includes(value)
	);
}

/** The next choice in the cycle, so one control covers all three. */
export function nextTheme(current: ThemeChoice): ThemeChoice {
	const index = THEME_CHOICES.indexOf(current);
	return THEME_CHOICES[(index + 1) % THEME_CHOICES.length];
}

/**
 * Put the resolved theme on `<html>`. `.dark` is what the `@custom-variant` in
 * globals.css keys off, and `color-scheme` is what makes native form controls,
 * scrollbars and the caret follow — without it a dark page still shows a white
 * scrollbar and a light date picker.
 */
export function applyTheme(choice: ThemeChoice): void {
	const prefersDark =
		typeof window !== "undefined" &&
		window.matchMedia("(prefers-color-scheme: dark)").matches;
	const isDark = choice === "dark" || (choice === "system" && prefersDark);
	document.documentElement.classList.toggle("dark", isDark);
	document.documentElement.style.colorScheme = isDark ? "dark" : "light";
}

/**
 * Runs in `<head>` before first paint, so there is no flash of the wrong
 * theme. Deliberately tiny, dependency-free and wrapped in try/catch: a
 * browser with storage disabled must still render the page rather than throw
 * before the body exists.
 */
export const THEME_BOOTSTRAP = `(function(){try{var c=localStorage.getItem("${THEME_STORAGE_KEY}");if(c!=="light"&&c!=="dark"&&c!=="system"){c="system"}var d=c==="dark"||(c==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light"}catch(_){}})();`;
