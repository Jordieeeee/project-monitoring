import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	applyTheme,
	isThemeChoice,
	readThemeChoice,
	resolveTheme,
	subscribeToTheme,
	systemPrefersDark,
	THEME_BOOTSTRAP,
	THEME_CHOICE_ATTRIBUTE,
	THEME_CHOICES,
	THEME_EVENT,
	THEME_STORAGE_KEY,
	writeThemeChoice,
	type ThemeChoice,
} from "@/lib/theme";

/**
 * The appearance module, tested against a hand-built DOM stub.
 *
 * There is no jsdom in this project and this suite does not add one: the
 * surface `lib/theme.ts` touches is four things — a class list, an inline
 * style, one attribute and `matchMedia` — and a stub that small is easier to
 * trust than a browser emulator, because every behaviour it asserts is one we
 * wrote down here rather than one we inherited.
 *
 * THE TEST THAT MATTERS MOST is "system follows the operating system LIVE".
 * Reading `prefers-color-scheme` once at load looks identical to following it
 * until the moment a laptop switches to dark at sunset with the page open, and
 * that is not a case anyone reproduces by accident. It is asserted here, along
 * with its mirror: an explicit Light choice must IGNORE the same event.
 *
 * The last test is an anti-drift guard. `THEME_BOOTSTRAP` is a hand-written
 * string that duplicates `applyTheme`'s logic so it can run in `<head>` before
 * any module loads. Two copies of one rule is exactly how a flash of the wrong
 * theme gets reintroduced months later, so the two are executed side by side
 * and required to agree in every combination.
 */

type Stub = {
	classes: Set<string>;
	colorScheme: string;
	attributes: Record<string, string>;
	store: Map<string, string>;
	/** Fires the `change` event on the live MediaQueryList, as the OS would. */
	setSystemDark: (dark: boolean) => void;
	listeners: { window: number; media: number };
};

let stub: Stub;

function installDom({ systemDark = false }: { systemDark?: boolean } = {}): Stub {
	const classes = new Set<string>();
	const attributes: Record<string, string> = {};
	const store = new Map<string, string>();
	const style = { colorScheme: "" };
	let dark = systemDark;

	const documentElement = {
		classList: {
			toggle(name: string, force: boolean) {
				if (force) classes.add(name);
				else classes.delete(name);
			},
		},
		style,
		setAttribute(name: string, value: string) {
			attributes[name] = value;
		},
	};

	// One MediaQueryList instance, as a real browser hands out per call — the
	// component subscribes to whichever it got, so the stub must keep serving
	// the same object for the event to reach the listener.
	const mediaTarget = new EventTarget();
	let mediaListeners = 0;
	const mql = {
		get matches() {
			return dark;
		},
		addEventListener(type: string, fn: EventListener) {
			mediaListeners++;
			mediaTarget.addEventListener(type, fn);
		},
		removeEventListener(type: string, fn: EventListener) {
			mediaListeners--;
			mediaTarget.removeEventListener(type, fn);
		},
	};

	const windowTarget = new EventTarget();
	let windowListeners = 0;

	const win = {
		matchMedia: (query: string) => {
			if (query !== "(prefers-color-scheme: dark)") {
				throw new Error(`unexpected media query: ${query}`);
			}
			return mql;
		},
		addEventListener(type: string, fn: EventListener) {
			windowListeners++;
			windowTarget.addEventListener(type, fn);
		},
		removeEventListener(type: string, fn: EventListener) {
			windowListeners--;
			windowTarget.removeEventListener(type, fn);
		},
		dispatchEvent: (event: Event) => windowTarget.dispatchEvent(event),
	};

	const storage = {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => {
			store.set(key, value);
		},
	};

	Object.assign(globalThis, {
		window: win,
		document: { documentElement },
		localStorage: storage,
	});

	return {
		classes,
		get colorScheme() {
			return style.colorScheme;
		},
		attributes,
		store,
		setSystemDark(next: boolean) {
			dark = next;
			mediaTarget.dispatchEvent(new Event("change"));
		},
		get listeners() {
			return { window: windowListeners, media: mediaListeners };
		},
	} as Stub;
}

beforeEach(() => {
	stub = installDom();
});

afterEach(() => {
	for (const key of ["window", "document", "localStorage"]) {
		delete (globalThis as Record<string, unknown>)[key];
	}
	vi.restoreAllMocks();
});

describe("isThemeChoice", () => {
	it("accepts exactly the three choices", () => {
		for (const choice of THEME_CHOICES) expect(isThemeChoice(choice)).toBe(true);
	});

	it("rejects anything else, including near-misses from storage", () => {
		for (const value of ["", "System", "DARK", "auto", null, undefined, 1, {}]) {
			expect(isThemeChoice(value)).toBe(false);
		}
	});
});

describe("resolveTheme", () => {
	it("returns an explicit choice unchanged, whatever the system says", () => {
		stub = installDom({ systemDark: true });
		expect(resolveTheme("light")).toBe("light");
		stub = installDom({ systemDark: false });
		expect(resolveTheme("dark")).toBe("dark");
	});

	it("resolves system against the current system preference", () => {
		stub = installDom({ systemDark: true });
		expect(systemPrefersDark()).toBe(true);
		expect(resolveTheme("system")).toBe("dark");

		stub = installDom({ systemDark: false });
		expect(systemPrefersDark()).toBe(false);
		expect(resolveTheme("system")).toBe("light");
	});
});

describe("applyTheme", () => {
	it("records the CHOICE and the RESOLVED appearance separately", () => {
		stub = installDom({ systemDark: true });
		applyTheme("system");

		// Resolved: the palette is dark.
		expect(stub.classes.has("dark")).toBe(true);
		expect(stub.colorScheme).toBe("dark");
		// Chosen: still "system", not the dark it happens to resolve to. This is
		// what lets the control show System rather than Dark.
		expect(stub.attributes[THEME_CHOICE_ATTRIBUTE]).toBe("system");
	});

	it("sets color-scheme so native controls and scrollbars follow", () => {
		applyTheme("dark");
		expect(stub.colorScheme).toBe("dark");
		applyTheme("light");
		expect(stub.colorScheme).toBe("light");
	});

	it("removes the dark class when moving back to light", () => {
		applyTheme("dark");
		expect(stub.classes.has("dark")).toBe(true);
		applyTheme("light");
		expect(stub.classes.has("dark")).toBe(false);
	});
});

describe("readThemeChoice", () => {
	it("defaults to system when nothing is stored", () => {
		expect(readThemeChoice()).toBe("system");
	});

	it("returns a stored choice", () => {
		stub.store.set(THEME_STORAGE_KEY, "dark");
		expect(readThemeChoice()).toBe("dark");
	});

	it("falls back to system rather than trusting a corrupted value", () => {
		stub.store.set(THEME_STORAGE_KEY, "midnight");
		expect(readThemeChoice()).toBe("system");
	});

	it("survives storage that throws, as Safari private mode does", () => {
		(globalThis as { localStorage: unknown }).localStorage = {
			getItem() {
				throw new Error("SecurityError");
			},
		};
		expect(readThemeChoice()).toBe("system");
	});
});

describe("writeThemeChoice", () => {
	it("persists the choice, applies it, and notifies this tab", () => {
		const heard: string[] = [];
		(globalThis.window as unknown as EventTarget).addEventListener(
			THEME_EVENT,
			() => heard.push("fired"),
		);

		writeThemeChoice("dark");

		expect(stub.store.get(THEME_STORAGE_KEY)).toBe("dark");
		expect(stub.classes.has("dark")).toBe(true);
		expect(stub.attributes[THEME_CHOICE_ATTRIBUTE]).toBe("dark");
		expect(heard).toEqual(["fired"]);
	});

	it("still applies the theme when storage is unavailable", () => {
		(globalThis as { localStorage: unknown }).localStorage = {
			getItem: () => null,
			setItem() {
				throw new Error("QuotaExceededError");
			},
		};

		expect(() => writeThemeChoice("dark")).not.toThrow();
		// The choice will not survive a reload, but the page still changes —
		// a control that visibly does nothing is the worse failure.
		expect(stub.classes.has("dark")).toBe(true);
	});
});

describe("subscribeToTheme", () => {
	it("🔴 follows the operating system LIVE while the choice is system", () => {
		stub = installDom({ systemDark: false });
		stub.store.set(THEME_STORAGE_KEY, "system");
		const onChange = vi.fn();
		const unsubscribe = subscribeToTheme(onChange);

		applyTheme("system");
		expect(stub.classes.has("dark")).toBe(false);

		// The laptop switches to dark at sunset, page still open.
		stub.setSystemDark(true);
		expect(stub.classes.has("dark")).toBe(true);
		expect(stub.colorScheme).toBe("dark");
		expect(onChange).toHaveBeenCalled();

		// ...and back again in the morning.
		stub.setSystemDark(false);
		expect(stub.classes.has("dark")).toBe(false);
		expect(stub.colorScheme).toBe("light");

		// Following the system never rewrites the stored choice into a
		// concrete theme — that would silently strand the user on whatever
		// the OS happened to be at the time.
		expect(stub.store.get(THEME_STORAGE_KEY)).toBe("system");

		unsubscribe();
	});

	it("ignores the operating system once a theme is chosen explicitly", () => {
		stub = installDom({ systemDark: false });
		stub.store.set(THEME_STORAGE_KEY, "light");
		const unsubscribe = subscribeToTheme(() => {});
		applyTheme("light");

		stub.setSystemDark(true);

		expect(stub.classes.has("dark")).toBe(false);
		expect(stub.attributes[THEME_CHOICE_ATTRIBUTE]).toBe("light");

		unsubscribe();
	});

	it("picks up a choice made in another tab", () => {
		stub.store.set(THEME_STORAGE_KEY, "system");
		const onChange = vi.fn();
		const unsubscribe = subscribeToTheme(onChange);

		// Another tab writes, then the browser fires `storage` here.
		stub.store.set(THEME_STORAGE_KEY, "dark");
		globalThis.window.dispatchEvent(new Event("storage"));

		expect(stub.classes.has("dark")).toBe(true);
		expect(stub.attributes[THEME_CHOICE_ATTRIBUTE]).toBe("dark");
		expect(onChange).toHaveBeenCalled();

		unsubscribe();
	});

	it("removes every listener it added", () => {
		const unsubscribe = subscribeToTheme(() => {});
		expect(stub.listeners).toEqual({ window: 2, media: 1 });
		unsubscribe();
		expect(stub.listeners).toEqual({ window: 0, media: 0 });
	});
});

describe("THEME_BOOTSTRAP", () => {
	/** Run the inline `<head>` script against the stub, as a browser would. */
	function runBootstrap() {
		new Function(THEME_BOOTSTRAP)();
	}

	it("agrees with applyTheme in every choice / system combination", () => {
		const cases: [ThemeChoice | "absent" | "corrupt", boolean][] = [];
		for (const choice of [...THEME_CHOICES, "absent", "corrupt"] as const) {
			for (const systemDark of [false, true]) cases.push([choice, systemDark]);
		}

		for (const [choice, systemDark] of cases) {
			// What the bootstrap produces.
			const boot = installDom({ systemDark });
			if (choice !== "absent") {
				boot.store.set(THEME_STORAGE_KEY, choice === "corrupt" ? "??" : choice);
			}
			runBootstrap();

			// What the module produces from the same starting point.
			const direct = installDom({ systemDark });
			if (choice !== "absent") {
				direct.store.set(THEME_STORAGE_KEY, choice === "corrupt" ? "??" : choice);
			}
			applyTheme(readThemeChoice());

			const describeState = (s: typeof boot) => ({
				dark: s.classes.has("dark"),
				colorScheme: s.colorScheme,
				choice: s.attributes[THEME_CHOICE_ATTRIBUTE],
			});

			expect(describeState(boot), `${choice} / systemDark=${systemDark}`).toEqual(
				describeState(direct),
			);
		}
	});

	it("never throws when storage is denied, so the page still renders", () => {
		installDom();
		(globalThis as { localStorage: unknown }).localStorage = {
			getItem() {
				throw new Error("SecurityError");
			},
		};
		expect(() => runBootstrap()).not.toThrow();
	});
});
