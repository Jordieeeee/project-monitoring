"use client";

import { History } from "lucide-react";
import { useState, useTransition } from "react";

import { FormAlert } from "@/components/form-alert";
import { LinkButton } from "@/components/link-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { loadProjectActivity } from "@/lib/server/projects/panel";

import { ProjectHistory } from "./project-history";

type Entries = Parameters<typeof ProjectHistory>[0]["entries"];

/*
  The drawer shows the latest few changes; "See all activity" opens the
  whole log in a dialog, fetched 30 at a time with "Load more" so a busy
  project never ships hundreds of rows with the page. The dialog loads on
  open, not on page load, and keeps what it fetched while it stays mounted.
*/
export function ProjectActivity({ projectId, projectName, latest, total, historicalReports }: { projectId: string; projectName: string; latest: Entries; total: number; historicalReports: number }) {
	const [open, setOpen] = useState(false);
	const [entries, setEntries] = useState<Entries>([]);
	const [page, setPage] = useState(0);
	const [failed, setFailed] = useState(false);
	const [pending, startTransition] = useTransition();

	function load(next: number) {
		setFailed(false);
		startTransition(async () => {
			try {
				const result = await loadProjectActivity(projectId, next);
				setEntries((current) => (next === 1 ? result.entries : [...current, ...result.entries]));
				setPage(next);
			} catch {
				setFailed(true);
			}
		});
	}

	function onOpenChange(next: boolean) {
		setOpen(next);
		if (next) load(1);
	}

	const more = entries.length < total;

	return (
		<section aria-labelledby="drawer-activity" className="space-y-3 border-t px-5 py-5 sm:px-6">
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
				<h3 id="drawer-activity" className="text-sm font-semibold">Recent activity</h3>
				{/* Old SLW monthly progress reports from before 2026-10-11, read-only. Linked only when this project has any. */}
				{historicalReports > 0 && (
					<LinkButton variant="ghost" size="sm" href={`/history/projects/${encodeURIComponent(projectId)}`}>
						Old progress reports (<span className="num">{historicalReports}</span>)
					</LinkButton>
				)}
			</div>
			<ProjectHistory entries={latest} />
			{total > latest.length && (
				<div className="flex flex-wrap items-center justify-between gap-3 pt-1">
					<p className="text-xs text-muted-foreground">
						Showing <span className="num">{latest.length}</span> of <span className="num">{total}</span>
					</p>
					<Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(true)}>
						<History aria-hidden="true" />
						See all activity
					</Button>
				</div>
			)}

			<Dialog open={open} onOpenChange={onOpenChange}>
				<DialogContent className="grid max-h-[min(88dvh,48rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-4 sm:max-w-2xl">
					<DialogHeader className="min-w-0">
						<DialogTitle>All activity</DialogTitle>
						<DialogDescription className="truncate">
							{projectName} · <span className="num">{total}</span> {total === 1 ? "entry" : "entries"}, newest first
						</DialogDescription>
					</DialogHeader>
					<div tabIndex={0} aria-label="Activity entries" className="min-h-0 overflow-y-auto overscroll-contain rounded-lg border p-4 focus-visible:outline-3 focus-visible:outline-ring">
						{entries.length > 0 ? (
							<ProjectHistory entries={entries} />
						) : pending ? (
							<p role="status" className="text-sm text-muted-foreground">Loading activity…</p>
						) : null}
						{failed && <div className="mt-4"><FormAlert>The activity could not be loaded. Close this and try again.</FormAlert></div>}
						{more && entries.length > 0 && (
							<div className="mt-4 flex justify-center">
								<Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => load(page + 1)}>
									{pending ? "Loading…" : "Load more"}
								</Button>
							</div>
						)}
					</div>
					<DialogFooter>
						<DialogClose render={<Button variant="outline" />}>Close</DialogClose>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</section>
	);
}
