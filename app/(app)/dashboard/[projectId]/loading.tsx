import { PageShell } from "../../_components/page-shell";

/** Skeleton mirroring the drill-down: headline, chart, period table, two cards. */
export default function LoadingProjectMonitoring() {
	return (
		<PageShell>
			<div className="space-y-2">
				<div className="h-4 w-40 animate-pulse rounded bg-muted" />
				<div className="h-8 w-80 max-w-full animate-pulse rounded bg-muted" />
				<div className="h-4 w-64 animate-pulse rounded bg-muted" />
			</div>

			<div className="space-y-4 rounded-xl border bg-card p-5">
				<div className="h-3 w-56 animate-pulse rounded bg-muted" />
				<div className="h-8 w-72 max-w-full animate-pulse rounded bg-muted" />
				<div className="h-4 w-96 max-w-full animate-pulse rounded bg-muted" />
				<div className="flex gap-2 border-t pt-4">
					<div className="h-5 w-32 animate-pulse rounded-full bg-muted" />
					<div className="h-5 w-40 animate-pulse rounded-full bg-muted" />
				</div>
			</div>

			<div className="space-y-6 rounded-xl border p-6">
				<div className="h-5 w-72 animate-pulse rounded bg-muted" />
				<div className="h-4 w-96 max-w-full animate-pulse rounded bg-muted" />
				<div className="aspect-[800/320] w-full animate-pulse rounded-xl border bg-muted/40" />
				<div className="rounded-xl border bg-card">
					<div className="h-9 border-b bg-muted/40" />
					{[0, 1, 2, 3, 4].map((row) => (
						<div
							key={row}
							className="flex items-center gap-6 border-b px-4 py-3 last:border-b-0"
						>
							<div className="h-4 w-24 animate-pulse rounded bg-muted" />
							<div className="h-4 flex-1 animate-pulse rounded bg-muted" />
							<div className="h-4 w-16 animate-pulse rounded bg-muted" />
							<div className="h-5 w-24 animate-pulse rounded-full bg-muted" />
						</div>
					))}
				</div>
			</div>

			<div className="grid gap-6 lg:grid-cols-2">
				{[0, 1].map((card) => (
					<div key={card} className="h-64 animate-pulse rounded-xl border bg-muted/20" />
				))}
			</div>

			<span role="status" className="sr-only">
				Loading the monitoring record for this project…
			</span>
		</PageShell>
	);
}
