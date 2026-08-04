import { PageShell } from "../_components/page-shell";

/** Skeleton mirroring the registry table so nothing shifts when data lands. */
export default function LoadingProjects() {
	return (
		<PageShell>
			<div className="space-y-2">
				<div className="h-8 w-64 animate-pulse rounded bg-muted" />
				<div className="h-4 w-96 max-w-full animate-pulse rounded bg-muted" />
			</div>
			<div className="h-11 w-full max-w-md animate-pulse rounded-lg bg-muted" />
			<div className="rounded-xl border bg-card">
				<div className="h-9 border-b bg-muted/40" />
				{[0, 1, 2, 3, 4].map((row) => (
					<div key={row} className="flex items-center gap-6 border-b px-4 py-4 last:border-b-0">
						<div className="h-4 flex-1 animate-pulse rounded bg-muted" />
						<div className="h-4 w-40 animate-pulse rounded bg-muted" />
						<div className="h-4 w-32 animate-pulse rounded bg-muted" />
						<div className="h-4 w-28 animate-pulse rounded bg-muted" />
						<div className="h-5 w-20 animate-pulse rounded-full bg-muted" />
					</div>
				))}
			</div>
			<span role="status" className="sr-only">
				Loading projects…
			</span>
		</PageShell>
	);
}
