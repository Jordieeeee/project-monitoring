import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

import { LinkButton } from "@/components/link-button";
import { cn } from "@/lib/utils";

const WIDTHS = {
	wide: "max-w-7xl", // tables and lists
	medium: "max-w-5xl", // reference/detail views
	narrow: "max-w-3xl", // forms
} as const;

/**
 * Page container. One spacing rhythm for every screen in the app.
 *
 * `space-y-6` between sections is the only vertical rhythm a page gets; a
 * screen that needs a tighter or a looser gap is a screen that has not decided
 * what its sections are.
 */
export function PageShell({
	width = "wide",
	children,
}: {
	width?: keyof typeof WIDTHS;
	children: ReactNode;
}) {
	return (
		/*
		  Mobile-first padding: 16px at the phone, 24px from `sm`, 32px from `lg`.
		  16px is the smallest gutter that still keeps a card's text off the
		  screen edge on a 320px device; going narrower buys one or two
		  characters per line and costs the page its margins.
		*/
		<div
			className={cn(
				"@container mx-auto min-w-0 space-y-6 page-gutter py-6 sm:py-8",
				WIDTHS[width],
			)}
		>
			{children}
		</div>
	);
}

/** Page title block: optional back link, title, one line of context, actions. */
export function PageHeader({
	title,
	description,
	back,
	actions,
}: {
	title: string;
	description?: string;
	back?: { href: string; label: string };
	actions?: ReactNode;
}) {
	return (
		<div className="space-y-2.5">
			{back && (
				/*
				  A BUTTON, NOT A TEXT LINK (2026-09-09). It was muted grey text with
				  an arrow glyph, which reads as a caption until you happen to hover
				  it — on screens whose whole content is a record, the one way back
				  should not be the least button-like thing on the page. `outline` and
				  `sm` give it a border and a 32px target without competing with the
				  page's primary action, and `LinkButton` keeps it a real anchor, so
				  middle-click still opens the registry in a new tab.
				*/
				<LinkButton
					href={back.href}
					variant="outline"
					size="sm"
					className="-ml-0.5 w-fit"
				>
					<ArrowLeft aria-hidden="true" />
					{back.label}
				</LinkButton>
			)}
			<div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
				<div className="min-w-0 space-y-1.5">
					{/*
					  The one h1 on the page. `text-balance` earns its place here:
					  project names in this registry run long ("Replacement of 8-inch
					  AC transmission main, Brgy. Darasa to Brgy. Sambat") and a
					  ragged two-line title reads as an accident.
					*/}
					<h1 className="text-2xl leading-tight font-semibold tracking-tight break-words text-balance">
						{title}
					</h1>
					{description && (
						<p className="max-w-2xl text-sm leading-relaxed text-muted-foreground text-pretty">
							{description}
						</p>
					)}
				</div>
				{actions && (
                    <div className="flex flex-wrap items-center gap-2">{actions}</div>
				)}
			</div>
		</div>
	);
}

/**
 * A titled band inside a page. Used where a screen holds two or more lists that
 * are not the same thing — the review queue and the approved record behind it,
 * the portfolio rollup and the portfolio table.
 */
export function SectionHeading({
	id,
	title,
	meta,
	actions,
}: {
	id: string;
	title: string;
	/** One line of context: a count, an ordering, a scope. */
	meta?: ReactNode;
	actions?: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
			<h2 id={id} className="text-base font-semibold tracking-tight">
				{title}
				{meta && (
					<span className="ml-2 text-sm font-normal text-muted-foreground">
						{meta}
					</span>
				)}
			</h2>
			{actions}
		</div>
	);
}
