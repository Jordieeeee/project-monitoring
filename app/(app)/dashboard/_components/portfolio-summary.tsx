import Link from "next/link";

import type { Portfolio } from "@/lib/server/dashboard/queries";
import { cn } from "@/lib/utils";

/**
 * The portfolio in five figures.
 *
 * Two kinds of number live here and they are kept apart on purpose. The
 * PERFORMANCE tiles count projects against their approved figures. The PROCESS
 * tiles count workflow state — periods nobody reported, reports waiting for a
 * decision — and sit in their own bordered group under their own heading, so
 * "3 awaiting review" is never read as a progress number.
 */
function Tile({
	label,
	value,
	hint,
	tone = "neutral",
	href,
}: {
	label: string;
	value: number;
	hint?: string;
	tone?: "neutral" | "behind" | "returned" | "overdue" | "pending" | "good";
	href?: string;
}) {
	const valueTone = {
		neutral: "text-foreground",
		good: "text-status-completed-foreground",
		behind: "text-status-returned-foreground",
		returned: "text-status-returned-foreground",
		overdue: "text-status-overdue-foreground",
		pending: "text-status-ongoing-foreground",
	}[tone];

	const body = (
		<>
			<span className="eyebrow block">{label}</span>
			{/*
			  The figure, then its meaning. A zero is as informative as a five
			  here — "0 behind plan" is the sentence the General Manager wants —
			  so a zero is never dimmed away.
			*/}
			<span
				className={cn(
					"num mt-1.5 block text-4xl leading-none font-semibold",
					valueTone,
				)}
			>
				{value}
			</span>
			{hint && (
				<span className="mt-2 block text-xs leading-normal text-muted-foreground text-pretty">
					{hint}
				</span>
			)}
		</>
	);

	const className = cn(
		"block rounded-xl border bg-card px-4 py-4",
		href &&
			"press transition-colors duration-(--duration-fast) hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
	);

	return href ? (
		<Link href={href} className={className}>
			{body}
		</Link>
	) : (
		<div className={className}>{body}</div>
	);
}

export function PortfolioSummary({
	summary,
	awaitingReview,
}: {
	summary: NonNullable<Portfolio["summary"]>;
	awaitingReview: number | null;
}) {
	return (
		<div className="space-y-4">
			<section aria-labelledby="performance-heading" className="space-y-2">
				<h2
					id="performance-heading"
					className="eyebrow"
				>
					Against plan · from approved reports only
				</h2>
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
					<Tile
						label="Projects monitored"
						value={summary.total}
						hint="Ongoing and completed projects in the registry."
					/>
					<Tile
						label="On or ahead of plan"
						value={summary.onPlan}
						tone={summary.onPlan > 0 ? "good" : "neutral"}
						hint="Latest approved figure at or above the baseline for that period."
					/>
					<Tile
						label="Behind plan"
						value={summary.behind}
						tone={summary.behind > 0 ? "behind" : "neutral"}
						hint="Latest approved figure below the baseline for that period."
					/>
					<Tile
						label="No approved record"
						value={summary.noRecord}
						hint="Nothing has been approved for these projects yet, so they cannot be assessed."
					/>
				</div>
			</section>

			<section aria-labelledby="process-heading" className="space-y-2">
				<h2
					id="process-heading"
					className="eyebrow"
				>
					Reporting process · not progress figures
				</h2>
				<div className="grid gap-3 rounded-xl border border-dashed bg-muted/20 p-3 sm:grid-cols-3">
					<Tile
						label="Projects with overdue periods"
						value={summary.projectsOverdue}
						tone={summary.projectsOverdue > 0 ? "overdue" : "neutral"}
						hint={`${summary.overduePeriods} ended ${summary.overduePeriods === 1 ? "period has" : "periods have"} no submission at all.`}
					/>
					{/*
					  A correction TWD asked for and never got back. Counted apart from
					  overdue: that is a period nobody reported, this is a period TWD
					  reported on and was ignored.
					*/}
					<Tile
						label="Awaiting resubmission"
						value={summary.projectsAwaitingResubmission}
						tone={
							summary.projectsAwaitingResubmission > 0 ? "returned" : "neutral"
						}
						hint={
							summary.oldestReturnDays === null
								? "Corrections you returned that South Luzon Water has not sent back."
								: `${summary.returnedPeriods} returned ${summary.returnedPeriods === 1 ? "period" : "periods"}; the longest has waited ${summary.oldestReturnDays} ${summary.oldestReturnDays === 1 ? "day" : "days"}.`
						}
					/>
					{awaitingReview !== null && (
						<Tile
							label="Reports awaiting your review"
							value={awaitingReview}
							tone={awaitingReview > 0 ? "pending" : "neutral"}
							hint="Submitted figures are not part of the record until you approve them."
							href="/review"
						/>
					)}
				</div>
			</section>
		</div>
	);
}
