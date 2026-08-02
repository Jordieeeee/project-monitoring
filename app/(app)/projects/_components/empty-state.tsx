import type { ReactNode } from "react";

/** Empty states carry the explanation — they are the first screen a new user sees. */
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
			<h2 className="text-base font-medium">{title}</h2>
			<div className="mx-auto mt-2 max-w-lg space-y-2 text-sm text-muted-foreground text-pretty">
				{children}
			</div>
			{action && <div className="mt-6 flex justify-center">{action}</div>}
		</div>
	);
}
