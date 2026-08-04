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
				"overflow-x-auto rounded-xl border bg-card",
				className,
			)}
		>
			<table className="w-full text-sm">
				<caption className="sr-only">{caption}</caption>
				<thead>
					<tr className="border-b bg-muted/40 text-left">{head}</tr>
				</thead>
				<tbody>{children}</tbody>
			</table>
		</div>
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
