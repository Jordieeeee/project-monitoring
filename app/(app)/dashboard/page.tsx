import Link from "next/link";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, PERIOD_NOUN } from "@/lib/periods";
import {
	getMonitoringIndex,
	getPortfolio,
} from "@/lib/server/dashboard/queries";

import { LinkButton } from "../_components/link-button";
import { PageHeader, PageShell } from "../_components/page-shell";
import { EmptyState } from "../projects/_components/empty-state";
import { WorkflowTag } from "./_components/period-state-badge";
import { PortfolioSummary } from "./_components/portfolio-summary";
import { PortfolioTable } from "./_components/portfolio-table";
import { ScopeFilter } from "./_components/scope-filter";

export const metadata = { title: "Monitoring" };

/**
 * The landing screen.
 *
 * TWD gets the portfolio: every monitored project, worst first, built entirely
 * from approved reports. South Luzon Water gets an index of the projects they
 * report on — a portfolio rollup is TWD's read of its own programme, so
 * `getPortfolio` returns nothing at all for them rather than a filtered view.
 */
export default async function DashboardPage({
	searchParams,
}: {
	searchParams: Promise<{ archived?: string }>;
}) {
	const { archived } = await searchParams;
	const portfolio = await getPortfolio({ includeArchived: archived === "1" });

	if (!portfolio.isTwd) return <SubmitterIndex />;

	const { user, rows, summary, awaitingReview, includeArchived } = portfolio;
	const isEmpty = rows.length === 0;

	return (
		<PageShell>
			<PageHeader
				title="Project monitoring"
				description={
					user.role === "GM"
						? "Where the joint-venture works stand against plan. Every figure here comes from a report you approved."
						: "Where the joint-venture works stand against plan. Every figure here comes from an approved report."
				}
			/>

			{isEmpty ? (
				<EmptyState
					title={
						includeArchived
							? "No projects in the registry"
							: "No active projects to monitor"
					}
					action={
						user.role === "ADMIN" ? (
							<LinkButton href="/projects/new">Register a project</LinkButton>
						) : (
							<LinkButton href="/projects" variant="outline">
								Open the registry
							</LinkButton>
						)
					}
				>
					<p>
						Monitoring draws on three things: a registered project, the planned
						baseline set against it, and progress reports the General Manager
						has approved.
					</p>
					<p>
						{includeArchived
							? "Nothing is registered yet."
							: "Every registered project is archived. Use the filter to include them."}
					</p>
				</EmptyState>
			) : (
				<>
					{summary && (
						<PortfolioSummary
							summary={summary}
							awaitingReview={awaitingReview}
						/>
					)}

					<div className="flex flex-wrap items-center justify-between gap-3">
						<h2 className="text-base font-medium">
							{rows.length === 1 ? "1 project" : `${rows.length} projects`}, most
							in need of attention first
						</h2>
						<ScopeFilter includeArchived={includeArchived} />
					</div>

					<PortfolioTable rows={rows} />

					<p className="text-xs text-muted-foreground text-pretty">
						Ordering: projects with an ended {PERIOD_NOUN} and no submission
						first, then projects behind their baseline by the
						deepest shortfall, then projects with no approved record, then the
						rest by target completion date.
					</p>
				</>
			)}
		</PageShell>
	);
}

/**
 * South Luzon Water's entry point: the projects they report on, and their own
 * reporting obligation against each. No TWD rollups, no comparison between
 * projects — the drill-down is where they read their own trajectory.
 */
async function SubmitterIndex() {
	const { rows } = await getMonitoringIndex();

	return (
		<PageShell width="medium">
			<PageHeader
				title="Your projects"
				description="Your reported progress against the planned baseline, project by project. Figures shown are the ones TWD has approved."
			/>

			{rows.length === 0 ? (
				<EmptyState title="No projects to report on">
					<p>
						Tanauan Water District registers the projects and their planned
						baselines. Once a project is registered it appears here and you can
						file progress reports against it.
					</p>
				</EmptyState>
			) : (
				<div className="grid gap-4 sm:grid-cols-2">
					{rows.map((row) => (
						<Card key={row.id}>
							<CardHeader>
								<CardTitle>
									<Link
										href={`/dashboard/${row.id}`}
										className="rounded-sm underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
									>
										{row.name}
									</Link>
								</CardTitle>
							</CardHeader>
							<CardContent className="space-y-3">
								<p className="text-sm text-muted-foreground">{row.location}</p>
								<dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
									<div>
										<dt className="text-xs text-muted-foreground">
											Latest approved
										</dt>
										<dd className="font-mono tabular-nums">
											{row.latestLabel ?? "—"}
										</dd>
									</div>
									<div>
										<dt className="text-xs text-muted-foreground">
											Target completion
										</dt>
										<dd className="font-mono tabular-nums">
											{formatDate(row.targetCompletionDate)}
										</dd>
									</div>
								</dl>
								<div className="flex flex-wrap gap-1">
									{row.overdueCount > 0 && (
										<WorkflowTag tone="overdue">
											{row.overdueCount} overdue
										</WorkflowTag>
									)}
									{row.returnedCount > 0 && (
										<WorkflowTag tone="returned">
											{row.returnedCount} returned to you
										</WorkflowTag>
									)}
									{row.pendingCount > 0 && (
										<WorkflowTag tone="pending">
											{row.pendingCount} with TWD
										</WorkflowTag>
									)}
									{row.overdueCount === 0 &&
										row.returnedCount === 0 &&
										row.pendingCount === 0 && (
											<span className="text-xs text-muted-foreground">
												Nothing outstanding
											</span>
										)}
								</div>
							</CardContent>
						</Card>
					))}
				</div>
			)}
		</PageShell>
	);
}
