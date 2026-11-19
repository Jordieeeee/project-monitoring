"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { LiveSearch } from "@/components/live-search";

import { DateRangeFilter } from "./date-range-filter";

/**
 * Search and a date range in one row (2026-11-19; the date range replaced the
 * Sort dropdown, and the grid is always most recently updated first). The
 * "Show" status dropdown was removed the same day: archived projects are
 * reached from the header's Archive button and every project from the
 * dashboard, both via `?filter=`, which is carried through here so changing the
 * date range keeps the view. Each control writes the URL, so a filtered list is
 * something you can bookmark or send, and Back restores it.
 */
export function ProjectToolbar({ q, filter, from, to }: {
	q: string;
	filter: string;
	from: string | null;
	to: string | null;
}) {
	const router = useRouter();
	const [pending, startTransition] = useTransition();

	function go(next: { range: { from: string; to: string } | null }) {
		const params = new URLSearchParams();
		if (q) params.set("q", q);
		const range = next.range;
		if (filter !== "current") params.set("filter", filter);
		if (range) {
			params.set("from", range.from);
			params.set("to", range.to);
		}
		startTransition(() => router.replace(params.size ? `/projects?${params}` : "/projects", { scroll: false }));
	}

	return (
		<div className="flex flex-col gap-3 md:flex-row md:items-center" aria-busy={pending}>
			<LiveSearch
				path="/projects"
				q={q}
				keep={{ filter: filter === "current" ? undefined : filter, from: from ?? undefined, to: to ?? undefined }}
				label="Search projects"
				placeholder="Search title or description"
				className="w-full md:max-w-md md:flex-1"
			/>
			<div className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground md:ml-auto md:flex-row md:items-center md:gap-2">
				<span aria-hidden="true">Updated</span>
				<DateRangeFilter
					label="Last updated"
					from={from}
					to={to}
					onChange={(range) => go({ range })}
					className="md:w-52"
				/>
			</div>
		</div>
	);
}
