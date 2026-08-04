import type { ReactNode } from "react";

/**
 * Empty states carry the explanation — they are the first screen a new user
 * sees, and on a fresh deployment they are most of the product.
 *
 * Two things they must always do, both of which the copy at each call site is
 * responsible for: explain the concept rather than announcing an absence
 * ("A project is one contracted work item…", not "No results"), and
 * distinguish "nothing exists yet" from "nothing matches this filter" — those
 * need different actions, and confusing them sends an administrator hunting
 * for a bug that is a filter.
 */
export function EmptyState({
	title,
	children,
	action,
}: {
	title: string;
	children: ReactNode;
	action?: ReactNode;
}) {
	return (
		<div className="rounded-xl border border-dashed bg-muted/20 px-6 py-14 text-center">
			<h2 className="text-base font-semibold tracking-tight text-balance">
				{title}
			</h2>
			<div className="mx-auto mt-2.5 max-w-lg space-y-2.5 text-sm leading-relaxed text-muted-foreground text-pretty">
				{children}
			</div>
			{action && <div className="mt-6 flex justify-center">{action}</div>}
		</div>
	);
}
