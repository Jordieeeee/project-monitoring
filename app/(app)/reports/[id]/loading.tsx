import { PageShell } from "../../_components/page-shell";

/** Skeleton mirroring a single report. */
export default function LoadingReport() {
	return (
		<PageShell width="narrow">
			<div className="space-y-2">
				<div className="h-4 w-36 animate-pulse rounded bg-muted" />
				<div className="h-8 w-80 max-w-full animate-pulse rounded bg-muted" />
				<div className="h-5 w-24 animate-pulse rounded-full bg-muted" />
			</div>
			{[0, 1].map((card) => (
				<div key={card} className="space-y-4 rounded-xl border bg-card p-5">
					<div className="h-5 w-48 animate-pulse rounded bg-muted" />
					<div className="h-9 w-32 animate-pulse rounded bg-muted" />
					<div className="h-20 w-full animate-pulse rounded bg-muted" />
				</div>
			))}
			<span role="status" className="sr-only">
				Loading report…
			</span>
		</PageShell>
	);
}
