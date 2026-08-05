"use client";

import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { Monitor, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

import {
	readThemeChoice,
	resolveTheme,
	subscribeToTheme,
	THEME_CHOICES,
	THEME_LABELS,
	THEME_OPTION_LABELS,
	writeThemeChoice,
	type ThemeChoice,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * THE APPEARANCE CONTROL — System · Light · Dark, all three visible at once.
 *
 * WHY A SEGMENTED CONTROL AND NOT THE CYCLING ICON IT REPLACES. A single
 * button that cycles hides both the current state and the available ones. It
 * cannot distinguish "dark" from "system, which happens to be dark right now"
 * — the two draw the same moon — and reaching a named state can take two
 * presses. Three segments answer "where am I" and "what else is there" in the
 * same glance, and every state is one press away. Do not regress this into a
 * dropdown or a menu: both re-hide the options behind an interaction, which is
 * the exact fault being fixed.
 *
 * ── HYDRATION, AND WHY THIS RENDERS TWICE ────────────────────────────────
 *
 * The server cannot know what this browser has stored, so the honest first
 * render is not the control. Guessing "system" and correcting a frame later
 * would either move the indicator visibly or, worse, announce the wrong
 * `aria-checked` — a control that lies for one frame.
 *
 * So before the first client snapshot this renders a PRESENTATIONAL pill:
 * identical geometry, `aria-hidden`, no radio semantics, nothing claiming to
 * be selected by React. After mount the real radio group replaces it.
 *
 * The trick that makes the swap invisible is that the SELECTED STATE IS NOT
 * RENDERED BY REACT AT ALL. Both the indicator's position and the selected
 * segment's colour come from CSS keyed on `html[data-theme-choice]`, which the
 * pre-paint bootstrap in `app/layout.tsx` sets before anything renders. The
 * placeholder is therefore already correct in the first painted frame, and
 * hydration changes only the ARIA and the event handlers — never a pixel. See
 * `app/globals.css`, "THEME SWITCHER", for those rules.
 *
 * The consequence worth stating: with JavaScript disabled the pill shows the
 * current appearance and cannot change it, and it is hidden from assistive
 * technology rather than announced as a control that does nothing. Theme
 * switching cannot work without JavaScript; pretending otherwise would be
 * worse than being quiet about it.
 *
 * ── SEMANTICS ────────────────────────────────────────────────────────────
 *
 * A radio group, not three buttons: the three options are one single-choice
 * question, and that is what `role="radiogroup"` + `role="radio"` say. Base UI
 * supplies the roving tabindex and arrow-key movement, so the group is one Tab
 * stop and the options are reached with the arrows — the behaviour a radio
 * group is expected to have. No new dependency: `@base-ui/react` is already
 * this project's primitive library.
 *
 * ── SURFACES ─────────────────────────────────────────────────────────────
 *
 * Two variants because the control sits on two very different surfaces, and a
 * single set of colours cannot clear AA on both. Every pair is measured in
 * CLAUDE.md §10; the values live in `app/globals.css` as `.theme-switch--band`
 * and `.theme-switch--paper`.
 */

const ICONS: Record<ThemeChoice, typeof Sun> = {
	system: Monitor,
	light: Sun,
	dark: Moon,
};

function getServerSnapshot(): null {
	return null;
}

/** The three icons, shared by the placeholder and the live control. */
function OptionIcon({ choice }: { choice: ThemeChoice }) {
	const Icon = ICONS[choice];
	return <Icon aria-hidden="true" className="size-4" />;
}

export function ThemeSwitcher({
	surface = "paper",
	className,
}: {
	/** `band` for the navy header, `paper` for a normal card/page surface. */
	surface?: "band" | "paper";
	className?: string;
}) {
	const choice = useSyncExternalStore(
		subscribeToTheme,
		readThemeChoice,
		getServerSnapshot,
	);

	const pill = cn(
		"theme-switch",
		surface === "band" ? "theme-switch--band" : "theme-switch--paper",
		className,
	);

	// 44px targets on touch. The band variant steps down to 36px at `md`,
	// which is where it moves out of the mobile navigation panel and into the
	// 64px header — a 48px pill would dominate that band, and at `md` and above
	// it is no longer the only way to reach the control on a phone.
	const option = cn(
		"theme-switch__option press",
		surface === "band" ? "size-11 md:h-9 md:w-11" : "size-11",
	);

	if (choice === null) {
		return (
			<div className={pill} aria-hidden="true">
				<span className="theme-switch__thumb" />
				{THEME_CHOICES.map((value) => (
					<span key={value} className={option} data-theme-option={value}>
						<OptionIcon choice={value} />
					</span>
				))}
			</div>
		);
	}

	return (
		<RadioGroup
			value={choice}
			onValueChange={(value) => writeThemeChoice(value as ThemeChoice)}
			aria-label="Appearance"
			className={pill}
		>
			<span className="theme-switch__thumb" aria-hidden="true" />
			{THEME_CHOICES.map((value) => (
				<Radio.Root
					key={value}
					value={value}
					data-theme-option={value}
					className={option}
					/*
					  The name says what the option IS, not what pressing it does:
					  in a radio group the selected state is announced separately,
					  so "Switch to light" would be read alongside "not selected"
					  and contradict itself. "System" additionally reports what it
					  currently resolves to, which is the one thing the icon cannot
					  show — a monitor glyph looks the same at noon and at midnight.
					*/
					aria-label={
						value === "system"
							? `${THEME_OPTION_LABELS.system} (currently ${THEME_LABELS[resolveTheme("system")].toLowerCase()})`
							: THEME_OPTION_LABELS[value]
					}
				>
					<OptionIcon choice={value} />
				</Radio.Root>
			))}
		</RadioGroup>
	);
}
