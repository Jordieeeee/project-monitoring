import { PageShell } from "../../_components/page-shell";

/** Skeleton mirroring the review screen: figures, evidence, decision panel. */
export default function LoadingReviewReport() {
	return (
		<PageShell width="medium">
			<div className="space-y-2">
				<div className="h-4 w-48 animate-pulse rounded bg-muted" />
				<div className="h-8 w-96 max-w-full animate-pulse rounded bg-muted" />
				<div className="h-5 w-64 max-w-full animate-pulse rounded bg-muted" />
			</div>

			<div className="space-y-4 rounded-xl border p-6">
				<div className="h-5 w-56 animate-pulse rounded bg-muted" />
				<div className="grid gap-6 sm:grid-cols-3">
					{[0, 1, 2].map((figure) => (
						<div key={figure} className="space-y-2">
							<div className="h-3 w-24 animate-pulse rounded bg-muted" />
							<div className="h-8 w-28 animate-pulse rounded bg-muted" />
						</div>
					))}
				</div>
			</div>

			{[0, 1].map((card) => (
				<div key={card} className="space-y-4 rounded-xl border p-6">
					<div className="h-5 w-48 animate-pulse rounded bg-muted" />
					<div className="h-24 w-full animate-pulse rounded bg-muted" />
				</div>
			))}

			<div className="space-y-4 rounded-xl border p-6">
				<div className="h-5 w-32 animate-pulse rounded bg-muted" />
				<div className="flex items-center justify-between gap-6 border-t pt-5">
					<div className="h-9 w-44 animate-pulse rounded-lg bg-muted" />
					<div className="h-9 w-36 animate-pulse rounded-lg bg-muted" />
				</div>
			</div>

			<span role="status" className="sr-only">
				Loading the report awaiting review…
			</span>
		</PageShell>
	);
}
