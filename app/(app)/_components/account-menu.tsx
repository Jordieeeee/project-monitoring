"use client";

import { Popover } from "@base-ui/react/popover";
import { IdCard, LogOut, UserRound } from "lucide-react";
import { useState } from "react";

import { LinkButton } from "@/components/link-button";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { SignOutDialog } from "./sign-out-button";

/**
 * THE ACCOUNT CONTROL — one mark on the band, everything about "you" behind it.
 *
 * It replaces three things that used to sit on the band side by side: the
 * signed-in name and role, the appearance switcher and the sign-out button.
 * The band now carries the District's seal at one end and the person's
 * initials at the other, which is the correct hierarchy for a government
 * record system — the institution owns the header, the operator is a guest in
 * it — and it gives the navigation, which carries the review count, the room
 * it used to have to fight for at `md`.
 *
 * 🟡 WHAT THIS COSTS, STATED RATHER THAN HIDDEN. CLAUDE.md §10 says of the
 * appearance switcher: "Do not regress it into a dropdown or a menu: both
 * re-hide the options behind an interaction, which is the exact fault being
 * fixed." Putting it in here does exactly that, and the specific loss is that
 * the band no longer shows the current appearance at a glance. Two things
 * soften it and neither erases it: the panel opens on HOVER, so reaching the
 * control costs a pointer movement rather than a click, and once open all
 * three options are still visible at once with the current one indicated —
 * the fault §10 was written against was a single icon that CYCLED, which hid
 * both the current state and the available ones. This was TWD's call; §10 has
 * been amended to record it rather than left to contradict the code.
 *
 * ── Why a Popover and not a Menu ────────────────────────────────────────
 *
 * The panel holds a radio group and a button, not a list of commands. Menu
 * semantics (`menuitem`, roving tabindex, type-ahead) would misdescribe the
 * appearance switcher, which is a real `radiogroup` and needs arrow keys of
 * its own — the two navigation models would fight. A popover is a plain
 * container: the switcher keeps its own semantics and its own arrow keys.
 *
 * ── Hover, and the three ways this is NOT hover-only ─────────────────────
 *
 * 🔴 Hover alone would make the sign-out control unreachable on a touch screen
 * and by keyboard. `Popover.Trigger` renders a real `<button>`, so pointer
 * press, Enter and Space all open it, `aria-expanded` is managed, and Escape
 * closes it — `openOnHover` only ADDS a path. The delays are deliberate:
 * `delay` keeps the panel from flashing open as the pointer crosses the band
 * on its way somewhere else, and `closeDelay` gives the pointer time to travel
 * the gap between the trigger and the panel without it vanishing mid-journey.
 *
 * The panel is NOT modal: it must not lock the page behind it, because a
 * pointer leaving the panel is a legitimate way to dismiss it.
 */

/**
 * The account mark's glyph — Heroicons' outline `user-circle`, supplied by TWD.
 *
 * WHY IT IS INLINE RATHER THAN AN IMPORT. Every other icon in this product
 * comes from `lucide-react`, which is the icon system; adding a second icon
 * package for one glyph would put two drawing conventions — different grids,
 * different stroke weights, different terminals — in the same header. Inlining
 * the one path keeps the dependency list honest about what is actually used.
 *
 * It inherits `currentColor` and takes its size from the caller, so it behaves
 * like the lucide icons around it. `strokeWidth` 1.5 is the artwork's own
 * weight, lighter than lucide's 2 — correct here, because this glyph is drawn
 * at 24px where lucide's row icons are drawn at 16px, and a heavier stroke at
 * that size closes up the space between the head and the shoulders.
 */
function UserCircleIcon({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.5}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			className={className}
		>
			<path d="M17.982 18.725A7.488 7.488 0 0 0 12 15.75a7.488 7.488 0 0 0-5.982 2.975m11.963 0a9 9 0 1 0-11.963 0m11.963 0A8.966 8.966 0 0 1 12 21a8.966 8.966 0 0 1-5.982-2.275M15 9.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
		</svg>
	);
}

export function AccountMenu({
	name,
	roleLabel,
	orgName,
}: {
	name: string;
	roleLabel: string;
	orgName: string;
}) {
	const [signOutOpen, setSignOutOpen] = useState(false);

	return (
		<>
			<Popover.Root>
				<Popover.Trigger
					openOnHover
					delay={120}
					closeDelay={200}
					render={
						<button
							type="button"
							/*
							  `bg-muted` on the band with `text-foreground` is the pair the
							  active nav link already uses, measured at 5.17:1 in §10 — this
							  introduces no new colour pair to re-measure. 40px square keeps
							  the 44px touch target inside the 64px band with the ring.
							*/
							className={cn(
								"flex size-10 items-center justify-center rounded-full transition-[box-shadow] duration-(--duration-fast)",
								/*
								  ONE FILL, NOT A HOVER FILL. `bg-muted` + `text-foreground`
								  is the pair the active nav link already uses, measured at
								  5.17:1 on the band in §10. The earlier `bg-muted/60` was an
								  unmeasured composite — §10 is explicit that a tint stops
								  being a measurable property of the token — and it is not
								  needed: the panel OPENS on hover, so the panel appearing is
								  already the strongest feedback a hover can have. The ring
								  is the quieter cue that survives the delay before it opens,
								  and it ties the mark to the panel while open.
								*/
								"bg-muted text-foreground",
								/*
								  🔴 THE RING IS INSET, AND THAT IS AN ALIGNMENT RULE, NOT A
								  STYLE ONE. Base UI aligns the panel to the trigger's LAYOUT
								  box — 40px. An outset ring paints 2px beyond that box on
								  every side, so the mark LOOKS 44px wide while the panel
								  still lines up with the 40px it actually occupies, and the
								  panel's right edge lands 2px inside the mark's visible
								  edge. Inset, the visible edge and the layout box are the
								  same thing and the panel is flush — with the mark, and so
								  with the page gutter both of them sit on.
								*/
								"ring-inset ring-border hover:ring-2 data-popup-open:ring-2",
								/*
								  Focus is an OUTLINE rather than the app's usual
								  `focus-visible:ring-*`, for two reasons that agree: a ring
								  here would inherit the inset above and be drawn under the
								  fill, and `ring-ring/50` is the known 1.4.11 failure §10
								  records (1.62:1 on --muted). Full-strength --ring outside
								  the mark is the treatment the theme switcher already uses.
								*/
								"focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring",
							)}
						/>
					}
				>
					{/*
					  🟡 A GLYPH, NOT THE PERSON'S INITIALS (TWD's call). The initials
					  said WHICH account was signed in from across the room; this says
					  only that an account is. In a system where every figure is
					  attributed, "am I signed in as the right person?" is a real
					  question, and the answer now costs a hover instead of a glance —
					  the panel beneath still names them. `size-5` rather than the
					  `size-4` used for row icons: at 16px a glyph rattles around inside
					  a 40px circle.
					*/}
					<UserCircleIcon className="size-6" />
					{/*
					  The name is what the pointer is being promised, so it is what the
					  accessible name says. `aria-expanded` and `aria-haspopup` come from
					  the trigger itself.
					*/}
					<span className="sr-only">{`Account: ${name}`}</span>
				</Popover.Trigger>

				<Popover.Portal>
					<Popover.Positioner sideOffset={8} align="end" className="z-50">
						<Popover.Popup
							className={cn(
								"w-64 origin-(--transform-origin) rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg",
								"transition-[transform,opacity] duration-(--duration-enter) ease-out",
								"data-starting-style:scale-[0.97] data-starting-style:opacity-0",
								"data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-ending-style:duration-(--duration-exit)",
							)}
						>
							{/*
							  Who you are. The reason the panel opens on hover at all.

							  🟡 The email address is deliberately NOT shown. `users.email`
							  and `auth.users.email` disagree on every seeded account
							  (§4), and the one this component would have is the profile
							  one — NOT the address the person signs in with. A panel that
							  states an address they cannot sign in with is worse than one
							  that states none.
							*/}
							<div className="px-3 pt-2.5 pb-3">
								<div className="flex items-center gap-2">
									{/*
									  Decorative, so `aria-hidden`: the name beside it is already
									  the text, and a screen reader announcing "user" before it
									  would add a word that carries nothing. Muted and `size-4`
									  to match the LogOut glyph two rows down — one icon weight
									  in the panel, not two.
									*/}
									<UserRound
										aria-hidden="true"
										className="size-4 shrink-0 text-muted-foreground"
									/>
									<div className="truncate text-sm leading-tight font-semibold">
										{name}
									</div>
								</div>
								{/*
								  `ml-6` = the icon's 16px plus the 8px gap, so the second line
								  starts on the same left edge as the name and the two read as
								  one block rather than as a label with something loose beneath
								  it.

								  It WRAPS rather than truncating: "General Manager · Tanauan
								  Water District" is wider than the panel, and `truncate` cut
								  it to "Tanauan Water …" — losing the organisation, which in
								  a two-organisation system is the half that says whose side
								  of the joint venture you are on. Two short lines cost
								  nothing here; an ambiguous one costs the point of the line.
								*/}
								<div className="mt-0.5 ml-6 text-xs leading-snug text-muted-foreground text-pretty">
									{roleLabel} · {orgName}
								</div>
							</div>

							<div className="-mx-1 border-t" />
							{/*
							  EVERY ROW STARTS ON THE SAME LEFT EDGE — measured, because
							  it was 5px out. The wrapper is `py-1`, NOT `p-1`: horizontal
							  padding here would stack on the popup's own `p-1` and push the
							  row inward, which is what put these icons at 22px while the
							  name and the eyebrow sat at 17px. Vertical padding from the
							  wrapper, horizontal from the button's `px-3`, and the four
							  bands share one margin. The icon is the second signal that a
							  row is an action and not another label.

							  🔴 `LinkButton`, NOT `<Button render={<Link/>}>`. `Button`
							  wraps Base UI's `ButtonPrimitive`, whose `nativeButton`
							  defaults to true — hand it a `render` that produces an `<a>`
							  and it (correctly) objects that native button semantics have
							  been removed. This row navigates, so an anchor is what it
							  should be: middle-click and "open in new tab" work, and the
							  accessible role matches what pressing it does.
							*/}
							<div className="py-1">
								<LinkButton
									href="/account"
									variant="ghost"
									className="w-full justify-start gap-2.5 px-3"
								>
									<IdCard aria-hidden="true" className="text-muted-foreground" />
									Your account
								</LinkButton>
							</div>
							<div className="-mx-1 border-t" />
							{/*
							  `surface="paper"`, not `"band"`: the panel is on `--popover`,
							  not on the navy. The variants differ only in the track and the
							  unselected glyph, which are exactly the values that answer to
							  the surface underneath — see §10.

							  The CONTROL is centred, the LABEL is not (TWD's call). The
							  switcher keeps `mx-auto` — `.theme-switch` is
							  `width: fit-content`, see `globals.css`, where the thumb maths
							  depends on it, so it is a block-level box of a definite width
							  and auto margins centre it honestly without stretching the
							  track. The eyebrow sits on the panel's content edge, the same
							  16px every other row starts on, so the four bands share one
							  left margin rather than three sharing one and this one
							  floating.
							*/}
							<div className="px-3 py-3">
								<div className="eyebrow mb-2">Appearance</div>
								<ThemeSwitcher surface="paper" className="mx-auto" />
							</div>
							<div className="-mx-1 border-t" />
							{/*
							  🔴 SIGN OUT STAYS LAST, AND ALONE. It is the way out, and the
							  only row here that can lose work — an SLW submitter is usually
							  part-way through the one report they file each month. Last is
							  where every account menu puts it, so it is where the hand
							  expects it; and keeping it furthest from the top edge, which
							  is where the pointer ENTERS a panel that opens on hover, is
							  what stops it being brushed on the way in.
							*/}
							<div className="py-1">
								<Button
									type="button"
									variant="ghost"
									className="w-full justify-start gap-2.5 px-3"
									onClick={() => setSignOutOpen(true)}
								>
									<LogOut aria-hidden="true" className="text-muted-foreground" />
									Sign out
								</Button>
							</div>
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>

			{/*
			  🔴 OUTSIDE the popover, deliberately. Opening the dialog moves focus
			  out of the panel, which closes it — and a dialog rendered inside the
			  panel would be unmounted by that close before it ever painted.
			*/}
			<SignOutDialog
				open={signOutOpen}
				onOpenChange={setSignOutOpen}
				userName={name}
			/>
		</>
	);
}
