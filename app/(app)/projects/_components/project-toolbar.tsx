"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { LiveSearch } from "@/components/live-search";
import { cn } from "@/lib/utils";

import { DateRangeFilter } from "./date-range-filter";

/**
 * Search and a date range in one row (2026-11-19; the date range replaced the
 * Sort dropdown, and the grid is always most recently updated first). The
 * "Show" status dropdown was removed the same day: archived projects are
 * reached from the header's Archive button and every project from the
 * dashboard, both via `?filter=`, which is carried through here so changing the
 * date range keeps the view. Each control writes the URL, so a filtered list is
 * something you can bookmark or send, and Back restores it.
 *
 * All · Ongoing · Completed (2026-11-22, the user's call) narrows the main view
 * by status — `?filter=ONGOING|COMPLETED`, the same values the dashboard's
 * Ongoing and Completed figures link to. "All" is every project not archived.
 * Shown only in the main view: Archive and "All projects" are separate views
 * reached from the header and the dashboard, with a breadcrumb back.
 */
const STATUS_TABS = [
	{ value: "current", label: "All" },
	{ value: "ONGOING", label: "Ongoing" },
	{ value: "COMPLETED", label: "Completed" },
] as const;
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

	const showStatus = STATUS_TABS.some((tab) => tab.value === filter);
	function statusHref(value: string) {
		const params = new URLSearchParams();
		if (q) params.set("q", q);
		if (value !== "current") params.set("filter", value);
		if (from && to) {
			params.set("from", from);
			params.set("to", to);
		}
		return params.size ? `/projects?${params}` : "/projects";
	}

	return (
		<div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center" aria-busy={pending}>
			<LiveSearch
				path="/projects"
				q={q}
				keep={{ filter: filter === "current" ? undefined : filter, from: from ?? undefined, to: to ?? undefined }}
				label="Search projects"
				placeholder="Search title or description"
				className="w-full md:max-w-md md:flex-1"
			/>
			{showStatus && (
				<nav aria-label="Project status" className="inline-flex w-full rounded-lg border bg-muted p-0.5 sm:w-fit">
					{STATUS_TABS.map((tab) => {
						const active = tab.value === filter;
						return (
							<Link
								key={tab.value}
								href={statusHref(tab.value)}
								replace
								scroll={false}
								prefetch={false}
								aria-current={active ? "page" : undefined}
								className={cn(
									"inline-flex h-8 flex-1 items-center justify-center rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors duration-(--duration-fast) outline-none focus-visible:ring-3 focus-visible:ring-ring sm:flex-none",
									active ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
								)}
							>
								{tab.label}
							</Link>
						);
					})}
				</nav>
			)}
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
