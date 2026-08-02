import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

const WIDTHS = {
	wide: "max-w-7xl", // tables and lists
	medium: "max-w-5xl", // reference/detail views
	narrow: "max-w-3xl", // forms
} as const;

/** Page container. One spacing rhythm for every screen in the app. */
export function PageShell({
	width = "wide",
	children,
}: {
	width?: keyof typeof WIDTHS;
	children: ReactNode;
}) {
	return (
		<div
			className={cn("mx-auto space-y-6 px-6 py-8 lg:px-8", WIDTHS[width])}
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
		<div className="space-y-2">
			{back && (
				<Link
					href={back.href}
					className="inline-block rounded-sm text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
				>
					← {back.label}
				</Link>
			)}
			<div className="flex flex-wrap items-start justify-between gap-4">
				<div className="space-y-1">
					<h1 className="text-2xl font-semibold tracking-tight text-balance">
						{title}
					</h1>
					{description && (
						<p className="max-w-2xl text-sm text-muted-foreground">
							{description}
						</p>
					)}
				</div>
				{actions && <div className="flex items-center gap-2">{actions}</div>}
			</div>
		</div>
	);
}
