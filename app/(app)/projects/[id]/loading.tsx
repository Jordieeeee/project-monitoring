import { PageShell } from "../../_components/page-shell";

/** Skeleton mirroring the project detail layout. */
export default function LoadingProject() {
	return (
		<PageShell width="medium">
			<div className="space-y-2">
				<div className="h-4 w-32 animate-pulse rounded bg-muted" />
				<div className="h-8 w-full max-w-lg animate-pulse rounded bg-muted" />
				<div className="h-4 w-72 max-w-full animate-pulse rounded bg-muted" />
			</div>
			<div className="h-5 w-24 animate-pulse rounded-full bg-muted" />

			<div className="rounded-xl border bg-card p-5">
				<div className="mb-6 h-5 w-40 animate-pulse rounded bg-muted" />
				<div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
					{[0, 1, 2, 3].map((metric) => (
						<div key={metric} className="space-y-2">
							<div className="h-3 w-24 animate-pulse rounded bg-muted" />
							<div className="h-6 w-28 animate-pulse rounded bg-muted" />
						</div>
					))}
				</div>
			</div>

			{[0, 1].map((card) => (
				<div key={card} className="space-y-3 rounded-xl border bg-card p-5">
					<div className="h-5 w-40 animate-pulse rounded bg-muted" />
					<div className="h-24 w-full animate-pulse rounded-lg bg-muted" />
				</div>
			))}
			<span role="status" className="sr-only">
				Loading project…
			</span>
		</PageShell>
	);
}
