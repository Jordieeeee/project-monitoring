import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The chrome around every hand-built data table in the app.
 *
 * Four screens each had their own copy of the same wrapper, the same header
 * row treatment and their own `HEAD_CELL` constant. Government users read down
 * columns, so alignment and row height carry meaning — which makes four
 * independent definitions of them a correctness problem, not a tidiness one.
 *
 * The `Table` primitive in `components/ui/` is the shadcn one and stays for
 * anything that wants it; this is the wrapper for the tables that are written
 * out as raw `<table>` because their cells are too structured for it.
 */
export function DataTable({
	caption,
	head,
	children,
	className,
}: {
	/** Always present, always `sr-only`. Announces what the table lists. */
	caption: string;
	head: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				// Container queries keep the card/table pair in step with the sidebar: a
				// screen that renders a DataTable also renders a RecordCardList, and
				// exactly one is visible at any available content width. See the note on
				// RecordCard for why this product does not scroll its tables sideways.
				"hidden min-w-0 overflow-x-auto rounded-xl border bg-card @4xl:block",
				className,
			)}
		>
			<table className="w-full text-sm">
				<caption className="sr-only">{caption}</caption>
				<thead>
					<tr className="border-b bg-muted text-left">{head}</tr>
				</thead>
				<tbody>{children}</tbody>
			</table>
		</div>
	);
}

/* =============================================================================
   THE MOBILE HALF OF EVERY TABLE
   ============================================================================= */

/**
 * Below a 56rem page container, every data table in this product becomes a list of these cards.
 *
 * WHY NOT HORIZONTAL SCROLL. The portfolio, the review queue and the registry
 * all put the reader's answer in the LAST columns — variance, reporting state,
 * status. A sideways-scrolling table at 375px shows the project name and hides
 * the answer behind a gesture nobody discovers, which is worse than useless on
 * the screen where a GM is deciding whether something needs attention. Priority
 * columns have the same failure in a politer form: they drop the columns that
 * are hardest to fit, which here are the ones that matter.
 *
 * WHY NOT A DIFFERENT CARD PER SCREEN. Four screens inventing four card
 * layouts is how a registry and a review queue stop looking like one product.
 * One card, one field grid, one title treatment, everywhere.
 *
 * The card is a `<ul>/<li>` list, not a table, because at this width it really
 * is a list — pretending otherwise would announce column headers a sighted
 * reader cannot see and a screen-reader user cannot use.
 */
export function RecordCardList({
	label,
	children,
	className,
}: {
	/** Announces what the list contains — the card list's `<caption>`. */
	label: string;
	children: ReactNode;
	className?: string;
}) {
	return (
		<ul
			aria-label={label}
			className={cn("space-y-3 @4xl:hidden", className)}
		>
			{children}
		</ul>
	);
}

/**
 * One record. `accent` mirrors the desktop row's left rule so the attention
 * tiers survive the change of shape — the ordering of the portfolio is its most
 * important property at every width.
 */
export function RecordCard({
	title,
	subtitle,
	badges,
	fields,
	note,
	action,
	accent,
	fill,
	className,
}: {
	/** Usually a link. The thing the record is about. */
	title: ReactNode;
	subtitle?: ReactNode;
	/** Status pills. Rendered under the title, where they read as the verdict. */
	badges?: ReactNode;
	/** The figures. Two per row — more than that and the values wrap to mush. */
	fields?: { label: string; value: ReactNode; wide?: boolean }[];
	/** A sentence qualifying the record, e.g. why it needs attention. */
	note?: ReactNode;
	/** The primary action. Full width, so it is an unmissable 44px target. */
	action?: ReactNode;
	accent?: string;
	fill?: string;
	className?: string;
}) {
	return (
		<li
			className={cn(
				/*
				  `relative` so a card whose title link carries `after:absolute
				  after:inset-0` becomes clickable across its whole face. Harmless
				  for cards that do not — it establishes a containing block and
				  paints nothing.
				*/
				"relative rounded-xl border bg-card p-4",
				fill,
				accent,
				className,
			)}
		>
			<div className="space-y-1">
				<div className="text-sm leading-snug font-medium text-balance">
					{title}
				</div>
				{subtitle && (
					<div className="text-xs text-muted-foreground text-pretty">
						{subtitle}
					</div>
				)}
			</div>

			{badges && (
				<div className="mt-2.5 flex flex-wrap items-center gap-1.5">{badges}</div>
			)}

			{fields && fields.length > 0 && (
				<dl className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-3.5">
					{fields.map((field) => (
						<div
							key={field.label}
							className={cn("min-w-0", field.wide && "col-span-2")}
						>
							<dt className="eyebrow">{field.label}</dt>
							<dd className="mt-0.5 text-sm break-words">{field.value}</dd>
						</div>
					))}
				</dl>
			)}

			{note && (
				<p className="mt-3 text-xs leading-snug text-muted-foreground text-pretty">
					{note}
				</p>
			)}

			{/*
			  🔴 `relative z-10`, for the same reason the registry's desktop action
			  cell carries it. When the card's title link stretches itself over the
			  whole face with `after:absolute after:inset-0`, that pseudo-element
			  paints above any non-positioned content in the card, so an
			  unpositioned action here would sit under it and pressing the action
			  would open the record instead. On a card with no stretched link this
			  changes nothing at all.
			*/}
			{action && (
				<div className="relative z-10 mt-4 [&>*]:w-full">{action}</div>
			)}
		</li>
	);
}

/**
 * A column header. `align="right"` for the numeric columns — text left,
 * numbers right, with no exceptions anywhere in this product.
 */
export function Th({
	align = "left",
	className,
	children,
}: {
	align?: "left" | "right";
	className?: string;
	children?: ReactNode;
}) {
	return (
		<th
			scope="col"
			className={cn(
				"eyebrow px-4 py-2.5",
				align === "right" && "text-right",
				className,
			)}
		>
			{children}
		</th>
	);
}

/** A body cell. `num` turns on the monospaced tabular treatment. */
export function Td({
	align = "left",
	num = false,
	muted = false,
	className,
	children,
}: {
	align?: "left" | "right";
	num?: boolean;
	muted?: boolean;
	className?: string;
	children?: ReactNode;
}) {
	return (
		<td
			className={cn(
				"px-4 py-3 align-top",
				align === "right" && "text-right",
				num && "num",
				muted && "text-muted-foreground",
				className,
			)}
		>
			{children}
		</td>
	);
}

/**
 * The row-heading cell. Every table here uses `<th scope="row">` for the thing
 * the row is about, so a screen reader announces "Brgy. Darasa main, Actual,
 * 52%" rather than three unattached figures.
 */
export function RowTh({
	className,
	children,
}: {
	className?: string;
	children: ReactNode;
}) {
	return (
		<th
			scope="row"
			className={cn(
				"max-w-xs px-4 py-3 text-left align-top font-normal",
				className,
			)}
		>
			{children}
		</th>
	);
}
