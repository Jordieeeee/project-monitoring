import type { ReactNode } from "react";

import { TwdSeal } from "@/components/brand";
import { ThemeSwitcher } from "@/components/theme-switcher";

/**
 * The shell every password-recovery screen sits in.
 *
 * WHY IT IS NOT THE SIGN-IN SPLIT. `/login` is the front door and earns a
 * 50/50 institutional panel: it is where someone decides whether they are in
 * the right system at all, and it has room for the paragraph that says so.
 * These three are transactional — one field, one button, one sentence — and
 * giving a single email input half a 1440px screen of navy makes the page look
 * like it lost its content. So the institution keeps a compact band across the
 * top at every width, and the work sits centred beneath it. The band is the
 * same `header-band` token as the sign-in panel and the signed-in header, so
 * it is recognisably the same system without pretending to be the same page.
 *
 * 🔴 THE SEAL AND THE DISTRICT'S NAME ARE ON EVERY WIDTH, INCLUDING 320px, and
 * that is not decoration. A recovery link is the one screen in this product
 * someone reaches from an EMAIL — the exact context a phishing page imitates.
 * A page asking a General Manager to type a new password with nothing on it to
 * say whose system it is would be teaching the habit that gets him
 * credential-harvested later.
 *
 * The `<h1>` is passed in rather than rendered here because each screen states
 * a different thing, and there is exactly one `<h1>` per page.
 */
export function AuthScreen({
	children,
	/** Rendered top-right on the paper surface, as on the sign-in screen. */
	showThemeSwitcher = true,
}: {
	children: ReactNode;
	showThemeSwitcher?: boolean;
}) {
	return (
		<div className="flex min-h-dvh flex-col">
			<header className="header-band px-4 py-4 px-safe sm:px-6 lg:px-8">
				<div className="mx-auto flex max-w-2xl items-center gap-3">
					<TwdSeal size={40} priority />
					<div className="min-w-0 leading-tight">
						<div className="text-sm font-semibold tracking-tight text-balance sm:text-base">
							Tanauan Water District
						</div>
						<div className="text-xs text-muted-foreground">
							Project monitoring · Batangas
						</div>
					</div>
				</div>
			</header>

			<main className="flex flex-1 flex-col px-4 py-8 px-safe sm:px-6 sm:py-12 lg:px-8">
				<div className="mx-auto w-full max-w-md">
					{showThemeSwitcher && (
						<div className="mb-6 flex justify-end">
							<ThemeSwitcher surface="paper" />
						</div>
					)}
					{children}
				</div>
			</main>

			<footer className="px-4 pb-8 px-safe sm:px-6 lg:px-8">
				<p className="mx-auto max-w-md text-xs text-muted-foreground text-pretty">
					Official system of record · Tanauan Water District, Batangas
				</p>
			</footer>
		</div>
	);
}

/**
 * The panel a recovery screen shows when the form is done or cannot be shown:
 * the sent confirmation, a dead link, the completed reset.
 *
 * 🔴 `role="status"` + `aria-live="polite"` IS THE POINT OF THIS COMPONENT.
 * Every one of these panels REPLACES a form rather than appearing beside it,
 * so a screen-reader user gets no other signal that anything happened — the
 * thing they were focused on simply stopped existing. The live region is what
 * turns that into an announcement. `polite` rather than `assertive` because
 * none of these interrupts anything the user is still doing.
 *
 * The entrance is `opacity` and `transform` only, at the project's
 * `--duration-enter`, and the global `prefers-reduced-motion` block in
 * `globals.css` neutralises the transform without this component repeating the
 * media query.
 */
export function AuthPanel({
	tone = "neutral",
	icon,
	children,
}: {
	/** `neutral` for progress and success, `warning` for a dead link. */
	tone?: "neutral" | "warning";
	icon?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div
			role="status"
			aria-live="polite"
			className={[
				"animate-in fade-in slide-in-from-bottom-2 duration-(--duration-enter) ease-out",
				"rounded-xl border p-5 sm:p-6",
				/*
				  🔴 FULL OPACITY, NOT A TINT. An `/60` fill composites against
				  whatever is behind it, which makes its real contrast a function
				  of the page rather than a property of the token — so it could
				  not be measured once and trusted. At full strength this is the
				  same pair `StatusPill` already ships and CLAUDE.md §10 already
				  measures: 6.99:1 light, 8.64:1 dark for the icon on the fill,
				  with body copy at 5.05:1 / 5.78:1 and headings at 15.44:1 /
				  12.60:1. All measured, both themes.
				*/
				tone === "warning"
					? "border-status-returned-foreground/25 bg-status-returned"
					: "border-border bg-card",
			].join(" ")}
		>
			{icon && <div className="mb-4">{icon}</div>}
			{children}
		</div>
	);
}
