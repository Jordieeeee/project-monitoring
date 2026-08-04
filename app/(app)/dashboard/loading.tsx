import { PageShell } from "../_components/page-shell";

/**
 * Skeleton mirroring the portfolio: four summary tiles, two process tiles, then
 * the table. Same boxes, same heights, so nothing shifts when the data lands.
 */
export default function LoadingDashboard() {
	return (
		<PageShell>
			<div className="space-y-2">
				<div className="h-8 w-64 animate-pulse rounded bg-muted" />
				<div className="h-4 w-[32rem] max-w-full animate-pulse rounded bg-muted" />
			</div>

			<div className="space-y-4">
				<div className="h-3 w-56 animate-pulse rounded bg-muted" />
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
					{[0, 1, 2, 3].map((tile) => (
						<div
							key={tile}
							className="h-32 animate-pulse rounded-xl border bg-muted/40"
						/>
					))}
				</div>
				<div className="h-3 w-52 animate-pulse rounded bg-muted" />
				<div className="grid gap-3 rounded-xl border border-dashed bg-muted/20 p-3 sm:grid-cols-3">
					{[0, 1, 2].map((tile) => (
						<div
							key={tile}
							className="h-32 animate-pulse rounded-xl border bg-muted/40"
						/>
					))}
				</div>
			</div>

			<div className="flex items-center justify-between gap-3">
				<div className="h-5 w-64 animate-pulse rounded bg-muted" />
				<div className="h-9 w-64 animate-pulse rounded-lg bg-muted" />
			</div>

			<div className="rounded-xl border bg-card">
				<div className="h-9 border-b bg-muted/40" />
				{[0, 1, 2, 3].map((row) => (
					<div
						key={row}
						className="flex items-center gap-6 border-b px-4 py-4 last:border-b-0"
					>
						<div className="h-4 flex-1 animate-pulse rounded bg-muted" />
						<div className="h-4 w-24 animate-pulse rounded bg-muted" />
						<div className="h-4 w-16 animate-pulse rounded bg-muted" />
						<div className="h-4 w-16 animate-pulse rounded bg-muted" />
						<div className="h-4 w-32 animate-pulse rounded bg-muted" />
						<div className="h-5 w-28 animate-pulse rounded-full bg-muted" />
						<div className="h-4 w-28 animate-pulse rounded bg-muted" />
					</div>
				))}
			</div>

			<span role="status" className="sr-only">
				Loading the project portfolio…
			</span>
		</PageShell>
	);
}
