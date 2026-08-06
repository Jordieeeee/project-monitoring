"use client";

import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/**
 * The one native `<select>` in this feature.
 *
 * It existed as a hand-rolled class string in three places — role and
 * organisation in the invite dialog, role again in the change-role dialog — and
 * two of those sit SIDE BY SIDE. Three copies of a control's geometry is how one
 * of them ends up a pixel taller than its neighbour after an unrelated edit,
 * which is the exact defect this component was extracted to close.
 *
 * ── WHY NATIVE, AND NOT THE `Select` PRIMITIVE ────────────────────────────
 * These render inside a modal. The Base UI Select portals a popup positioned
 * against its trigger; nesting that inside a dialog which is itself portalled
 * and focus-trapped is where popup libraries go wrong, and the payoff would be a
 * nicer chevron. A native select gets the platform's own picker — a full-height
 * wheel on iOS, which is the better control on the device where this screen is
 * hardest to use — and needs no focus management at all.
 *
 * ── THE GEOMETRY, WHICH IS NOT ARBITRARY ──────────────────────────────────
 * `h-11 md:h-9` and `text-base md:text-sm` match `Input`: 44px and 16px on
 * touch, stepping down at `md`. Dropping to `text-sm` at the base breakpoint is
 * what makes iOS Safari zoom the page on focus (CLAUDE.md §10), so it stays.
 *
 * `appearance-none` plus an explicit chevron is deliberate. Left native, the
 * arrow is drawn by the OS at an inset the browser chooses — so two selects in
 * one row can carry visibly different indicators across platforms, and the
 * control looks unrelated to every other bordered control in the product. The
 * chevron here is the same `lucide` icon, at the same inset, as the `Select`
 * primitive's. `pr-9` reserves room for it so a long option label cannot run
 * underneath.
 */
export function NativeSelect({
	className,
	children,
	...props
}: ComponentProps<"select">) {
	return (
		<div className="relative">
			<select
				className={cn(
					"h-11 w-full appearance-none rounded-lg border border-input bg-card pl-3 pr-9 text-base",
					"transition-[color,background-color,border-color,box-shadow] duration-(--duration-fast) ease-(--ease-out)",
					"focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
					"disabled:cursor-not-allowed disabled:opacity-50",
					"aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20",
					"md:h-9 md:text-sm",
					className,
				)}
				{...props}
			>
				{children}
			</select>
			{/*
			  `aria-hidden` and `pointer-events-none`: the select underneath owns
			  every interaction and announces itself. A focusable decoration here
			  would put a second, useless tab stop beside every dropdown.
			*/}
			<svg
				aria-hidden="true"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth={2}
				strokeLinecap="round"
				strokeLinejoin="round"
				className="pointer-events-none absolute inset-y-0 right-3 my-auto size-4 text-muted-foreground"
			>
				<path d="m6 9 6 6 6-6" />
			</svg>
		</div>
	);
}
