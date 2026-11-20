"use client";

import { Check, Circle } from "lucide-react";

import { checkPassword } from "@/lib/password-reset";

/**
 * The live requirement checklist. Not a strength meter, deliberately.
 *
 * A percentage bar claims a measurement nobody is making — it cannot know the
 * attacker's wordlist, so "78% strong" is a number with no referent, and the
 * one thing it reliably teaches is that `P@ssw0rd1!` scores well. A rule
 * either passes or it does not, the reader can see which one is failing, and
 * the failing one names the fix.
 *
 * ── ANNOUNCEMENT ─────────────────────────────────────────────────────────
 * 🔴 THE LIST ITSELF IS NOT A LIVE REGION, AND THAT IS THE ACCESSIBLE CHOICE,
 * not a shortcut. Marking the `<ul>` live would fire a fresh announcement on
 * every keystroke — twelve interruptions while typing a twelve-character
 * password, each one talking over the character echo the user needs to hear.
 * Instead a single sr-only status line carries the summary, and it only
 * changes when the COUNT changes, so it speaks at most four times for a
 * password that goes from nothing to valid.
 *
 * Each item still states its own status in text (`sr-only` "met" / "not yet"),
 * so a user navigating the list by line hears the verdict rather than
 * inferring it from an icon they cannot see.
 *
 * ── COLOUR IS NEVER ALONE ────────────────────────────────────────────────
 * A met rule is a filled check AND a colour change AND the word "met" in the
 * accessible name. CLAUDE.md §10's rule about variance direction is the same
 * rule as this one: roughly 8% of men cannot separate the green from the grey,
 * and this system's users are not pre-screened.
 *
 * ── MOBILE ───────────────────────────────────────────────────────────────
 * One column at every width, which is the answer to "which element is most
 * likely to overflow at 375px": none of them, because there is no grid to
 * overflow. Labels are short by construction (`PASSWORD_RULES`), the icon is a
 * fixed 16px in a `shrink-0` box, and the text takes the remaining width with
 * `text-pretty`. At 320px the longest label, "At least 12 characters", is well
 * inside one line; anything longer wraps under itself rather than pushing the
 * icon off the row. A two-column layout was rejected for exactly that reason —
 * it buys vertical space on a screen that has plenty and breaks on the width
 * that has none.
 */
export function PasswordRequirements({
	password,
	email,
	id,
	forSomeoneElse = false,
}: {
	password: string;
	email: string;
	/**
	 * True when an administrator is setting another person's temporary password,
	 * so the email rule says "their", not "your" (the New user dialog read
	 * "Is not your email address" about the new user's address).
	 */
	forSomeoneElse?: boolean;
	/** Referenced by the password input's `aria-describedby`. */
	id: string;
}) {
	const rules = checkPassword(password, email);
	const met = rules.filter((rule) => rule.met).length;

	return (
		<div>
			<p className="eyebrow mb-2">Password requirements</p>

			<ul id={id} className="space-y-2">
				{rules.map((rule) => (
					<li key={rule.id} className="flex items-start gap-2 text-sm">
						{rule.met ? (
							<Check
								aria-hidden="true"
								className="mt-0.5 size-4 shrink-0 text-status-completed-foreground"
								strokeWidth={3}
							/>
						) : (
							<Circle
								aria-hidden="true"
								className="mt-0.5 size-4 shrink-0 text-muted-foreground"
								strokeWidth={2}
							/>
						)}
						<span
							className={
								rule.met
									? "text-foreground text-pretty"
									: "text-muted-foreground text-pretty"
							}
						>
							{forSomeoneElse ? rule.label.replace(/\byour\b/, "their") : rule.label}
							<span className="sr-only">
								{rule.met ? " — met" : " — not yet met"}
							</span>
						</span>
					</li>
				))}
			</ul>

			{/*
			  The one live region. Changes only when `met` changes, so it does not
			  talk over the user typing.
			*/}
			<p role="status" aria-live="polite" className="sr-only">
				{met} of {rules.length} password requirements met.
			</p>
		</div>
	);
}
