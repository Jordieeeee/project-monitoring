import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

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

export type Crumb = { href: string; label: string };

/**
 * Where am I, and how did I get here. Ancestors are links; the current page
 * closes the trail as plain text with `aria-current="page"`.
 *
 * SUPERSEDES the outline "back" button (2026-11-19). That button answered
 * "how do I go back one step" but not "where am I": a document three levels
 * down (Projects › a project › its documents › one document) offered one
 * button labelled with the immediate parent and nothing above it. A trail
 * answers both, and every ancestor is one click away rather than several.
 *
 * Below `sm` the trail collapses to its immediate parent with a back chevron —
 * a full trail of long project names wraps to four lines on a phone, and on a
 * phone "up one level" is the question being asked.
 */
export function Breadcrumbs({ items, current }: { items: Crumb[]; current: string }) {
	if (!items.length) return null;
	const parent = items[items.length - 1];
	return (
		<nav aria-label="Breadcrumb" className="text-sm">
			<Link
				href={parent.href}
				className="inline-flex min-h-11 items-center gap-1 rounded-md pr-2 font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring sm:hidden"
			>
				<ChevronLeft aria-hidden="true" className="size-4" />
				<span className="max-w-[16rem] truncate">{parent.label}</span>
			</Link>
			<ol className="hidden flex-wrap items-center gap-x-1.5 gap-y-1 sm:flex">
				{items.map((item) => (
					<li key={item.href} className="flex min-w-0 items-center gap-1.5">
						<Link
							href={item.href}
							className="max-w-[18rem] truncate rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring"
						>
							{item.label}
						</Link>
						<ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
					</li>
				))}
				<li aria-current="page" className="min-w-0 max-w-[24rem] truncate text-muted-foreground">
					{current}
				</li>
			</ol>
		</nav>
	);
}

/** Page title block: optional breadcrumb trail, title, one line of context, actions. */
export function PageHeader({
	title,
	description,
	breadcrumbs,
	meta,
	actions,
}: {
	title: string;
	description?: string;
	/** Ancestors of this page, outermost first. The title closes the trail. */
	breadcrumbs?: Crumb[];
	/** A row of facts under the description: status, dates, owner. */
	meta?: ReactNode;
	actions?: ReactNode;
}) {
	return (
		<div className="space-y-3">
			{breadcrumbs && <Breadcrumbs items={breadcrumbs} current={title} />}
			<div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
				{/*
				  Basis 28rem: the title block keeps a readable measure and the
				  actions wrap BELOW it when both cannot fit, instead of squeezing
				  the description into a one-word column beside the buttons (which
				  is what a plain flex-1 did at phone width).
				*/}
				<div className="min-w-0 flex-[1_1_28rem] space-y-1.5">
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
					{meta && <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-sm">{meta}</div>}
				</div>
				{actions && (
					<div className="flex flex-wrap items-center gap-2">{actions}</div>
				)}
			</div>
		</div>
	);
}

/** One labelled fact in a PageHeader `meta` row: "Target · 19 Mar 2027". */
export function MetaItem({ label, children }: { label: string; children: ReactNode }) {
	return (
		<span className="inline-flex items-baseline gap-1.5">
			<span className="text-muted-foreground">{label}</span>
			<span className="font-medium">{children}</span>
		</span>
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
