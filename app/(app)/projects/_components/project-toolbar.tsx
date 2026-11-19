"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { LiveSearch } from "@/components/live-search";
import { FormSelect } from "@/components/ui/form-select";

/**
 * Search, filter and sort in one row (2026-11-19). Each control writes the URL,
 * so a filtered, sorted list is something you can bookmark or send, and Back
 * restores it. Changing filter or sort returns to page 1.
 */
export function ProjectToolbar({ q, sort, filter, sorts, filters }: {
	q: string;
	sort: string;
	filter: string;
	sorts: Record<string, string>;
	filters: Record<string, string>;
}) {
	const router = useRouter();
	const [pending, startTransition] = useTransition();

	function go(next: { sort?: string; filter?: string }) {
		const params = new URLSearchParams();
		if (q) params.set("q", q);
		const nextFilter = next.filter ?? filter;
		const nextSort = next.sort ?? sort;
		if (nextFilter !== "current") params.set("filter", nextFilter);
		if (nextSort !== "updated") params.set("sort", nextSort);
		startTransition(() => router.replace(params.size ? `/projects?${params}` : "/projects", { scroll: false }));
	}

	return (
		<div className="flex flex-col gap-3 md:flex-row md:items-center" aria-busy={pending}>
			<LiveSearch
				path="/projects"
				q={q}
				keep={{ filter: filter === "current" ? undefined : filter, sort: sort === "updated" ? undefined : sort }}
				label="Search projects"
				placeholder="Search title or description"
				className="w-full md:max-w-md md:flex-1"
			/>
			<div className="grid grid-cols-2 gap-3 md:ml-auto md:flex">
				<label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground md:flex-row md:items-center md:gap-2">
					<span>Show</span>
					<FormSelect
						aria-label="Show projects"
						value={filter}
						options={Object.entries(filters).map(([value, label]) => ({ value, label }))}
						onChange={(event) => go({ filter: event.target.value })}
						className="md:w-40"
					/>
				</label>
				<label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground md:flex-row md:items-center md:gap-2">
					<span>Sort</span>
					<FormSelect
						aria-label="Sort projects"
						value={sort}
						options={Object.entries(sorts).map(([value, label]) => ({ value, label }))}
						onChange={(event) => go({ sort: event.target.value })}
						className="md:w-40"
					/>
				</label>
			</div>
		</div>
	);
}
