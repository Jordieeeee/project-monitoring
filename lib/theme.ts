/**
 * Light and dark appearance.
 *
 * This module is the ONE definition of how the appearance choice is stored,
 * read and applied. Three consumers share it and must never disagree:
 *
 *  1. `THEME_BOOTSTRAP`, inlined in `<head>` by `app/layout.tsx`, which runs
 *     before first paint.
 *  2. `ThemeSwitcher` (`components/theme-switcher.tsx`), the segmented control.
 *  3. The CSS in `app/globals.css` that positions the switcher's indicator.
 *
 * Pure and client-safe: no database, no secrets, no server imports.
 *
 * "System" is the default and a first-class choice, not merely an initial
 * value — someone who turns dark on for one evening still needs a way back to
 * following the operating system, and the interface has to be able to show
 * that "system" is what they are on. That is why the stored value is the
 * CHOICE ("system") and never the resolved appearance ("dark"): resolving at
 * write time would silently convert a system user into a dark user the first
 * time they happened to load the page at night.
 *
 * TWO ATTRIBUTES, TWO JOBS, and the distinction is load-bearing:
 *
 *  - `.dark` on `<html>` is the RESOLVED appearance. It is what the
 *    `@custom-variant dark` in globals.css keys off, and it answers "which
 *    palette am I painting with".
 *  - `data-theme-choice` on `<html>` is the STORED CHOICE. It answers "which
 *    of the three did the user pick", which is a different question — system
 *    and dark resolve to the same palette but must not look the same in the
 *    control.
 *
 * Keeping the choice on the document element is what lets the switcher render
 * its selected segment and its indicator position in pure CSS, from markup the
 * server produced without knowing anything about this browser. See
 * `components/theme-switcher.tsx` for why that matters.
 */

export const THEME_CHOICES = ["system", "light", "dark"] as const;

export type ThemeChoice = (typeof THEME_CHOICES)[number];

/** localStorage key. Read by the bootstrap script, so it is a literal there. */
export const THEME_STORAGE_KEY = "twd-theme";

/** Mirrors the stored choice onto `<html>`. Also a literal in the bootstrap. */
export const THEME_CHOICE_ATTRIBUTE = "data-theme-choice";

/**
 * Fired on this tab when the choice changes. The `storage` event covers other
 * tabs but deliberately does not fire in the tab that wrote the value.
 */
export const THEME_EVENT = "twd-theme-change";

export const THEME_LABELS: Record<ThemeChoice, string> = {
	system: "System",
	light: "Light",
	dark: "Dark",
};

/**
 * The accessible name of each option. An icon-only control has no visible
 * text, so this is the only name a screen reader gets — it says what the
 * option IS rather than what pressing it does, because in a radio group the
 * selected state is announced separately.
 */
export const THEME_OPTION_LABELS: Record<ThemeChoice, string> = {
	system: "System theme",
	light: "Light theme",
	dark: "Dark theme",
};

export function isThemeChoice(value: unknown): value is ThemeChoice {
	return (
		typeof value === "string" &&
		(THEME_CHOICES as readonly string[]).includes(value)
	);
}

/**
 * Does the operating system currently ask for a dark appearance?
 *
 * Guarded for the server and for browsers without `matchMedia`, so this module
 * can be imported anywhere without a `typeof window` check at every call site.
 */
export function systemPrefersDark(): boolean {
	if (typeof window === "undefined" || !window.matchMedia) return false;
	return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** The appearance a choice resolves to right now. */
export function resolveTheme(choice: ThemeChoice): "light" | "dark" {
	if (choice === "system") return systemPrefersDark() ? "dark" : "light";
	return choice;
}

/**
 * Put the choice and its resolved appearance on `<html>`.
 *
 * `color-scheme` is what makes native form controls, scrollbars and the text
 * caret follow the theme — without it a dark page still shows a white
 * scrollbar and a light native date picker.
 */
export function applyTheme(choice: ThemeChoice): void {
	if (typeof document === "undefined") return;
	const isDark = resolveTheme(choice) === "dark";
	const root = document.documentElement;
	root.classList.toggle("dark", isDark);
	root.style.colorScheme = isDark ? "dark" : "light";
	root.setAttribute(THEME_CHOICE_ATTRIBUTE, choice);
}

/**
 * The stored choice, defaulting to "system".
 *
 * Wrapped in try/catch because Safari in private mode throws on
 * `localStorage` access rather than returning null. A browser that cannot
 * remember a preference should still render the page correctly.
 */
export function readThemeChoice(): ThemeChoice {
	try {
		const stored = localStorage.getItem(THEME_STORAGE_KEY);
		return isThemeChoice(stored) ? stored : "system";
	} catch {
		return "system";
	}
}

/**
 * Record a choice and apply it immediately.
 *
 * The write is attempted first but never allowed to prevent the apply: if
 * storage is unavailable the theme still changes for this page view, which is
 * a better failure than a control that visibly does nothing.
 */
export function writeThemeChoice(choice: ThemeChoice): void {
	try {
		localStorage.setItem(THEME_STORAGE_KEY, choice);
	} catch {
		// Storage denied — the choice simply will not survive a reload.
	}
	applyTheme(choice);
	window.dispatchEvent(new Event(THEME_EVENT));
}

/**
 * Subscribe to every way the effective theme can change:
 *
 *  - this tab's own switcher (`THEME_EVENT`),
 *  - another tab's switcher (`storage`),
 *  - the OPERATING SYSTEM changing appearance while the page is open.
 *
 * The third is the one that is easy to get wrong. Reading
 * `prefers-color-scheme` once at load is not "following the system"; a laptop
 * that switches to dark at sunset has to take an open page with it. The
 * listener is registered unconditionally rather than only while the choice is
 * "system", because the choice can change to "system" without this
 * subscription being torn down and re-created.
 *
 * `applyTheme` is called from here — not only from the switcher — so the
 * document is corrected even when the change originated outside React.
 */
export function subscribeToTheme(onChange: () => void): () => void {
	const media = window.matchMedia?.("(prefers-color-scheme: dark)");

	const handleSystemChange = () => {
		// Only "system" tracks the OS, but applying unconditionally is both
		// harmless and self-healing: for an explicit choice it is a no-op.
		applyTheme(readThemeChoice());
		onChange();
	};

	const handleStoredChange = () => {
		applyTheme(readThemeChoice());
		onChange();
	};

	window.addEventListener(THEME_EVENT, handleStoredChange);
	window.addEventListener("storage", handleStoredChange);
	media?.addEventListener("change", handleSystemChange);

	return () => {
		window.removeEventListener(THEME_EVENT, handleStoredChange);
		window.removeEventListener("storage", handleStoredChange);
		media?.removeEventListener("change", handleSystemChange);
	};
}

/**
 * Runs in `<head>` before first paint, so there is no flash of the wrong
 * theme. Deliberately tiny, dependency-free and wrapped in try/catch: a
 * browser with storage disabled must still render the page rather than throw
 * before the body exists.
 *
 * It sets BOTH the resolved appearance and the stored choice, which is what
 * lets the theme switcher paint its correct selected state in the very first
 * frame — before React has hydrated and before any component knows what this
 * browser prefers.
 */
export const THEME_BOOTSTRAP = `(function(){try{var c=localStorage.getItem("${THEME_STORAGE_KEY}");if(c!=="light"&&c!=="dark"&&c!=="system"){c="system"}var d=c==="dark"||(c==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light";e.setAttribute("${THEME_CHOICE_ATTRIBUTE}",c)}catch(_){}})();`;
