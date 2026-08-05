import { redirect } from "next/navigation";

import {
	EncodedOnBehalfBadge,
	ReportStatusBadge,
} from "@/components/report-status-badge";
import { AttachmentList } from "@/components/attachment-list";
import { SlwAttribution } from "@/components/brand";
import { MetricDeltaText } from "@/components/metric-delta";
import { ReviewTrail } from "@/components/review-trail";
import { StatusPill } from "@/components/status-pill";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ROLE_LABELS } from "@/lib/constants";
import { formatPeso } from "@/lib/money";
import { formatDate, formatPeriod } from "@/lib/periods";
import {
	formatReportValue,
	PRIMARY_METRIC,
	REPORT_FIELDS,
	reportValuesFrom,
} from "@/lib/report-fields";
import { getReportAttachments } from "@/lib/server/attachments/queries";
import { getReportForReview } from "@/lib/server/review/queries";
import { cn } from "@/lib/utils";

import { PageHeader, PageShell } from "../../_components/page-shell";
import { ReviewDecision } from "../_components/review-decision";
import { TrajectoryTable } from "../_components/trajectory-table";

export const metadata = { title: "Review report" };

/**
 * One figure. `emphasis` decides how loudly it is said.
 *
 * The reported figure is the thing under review, so it is the largest number
 * on the screen; the planned figure is the yardstick and is deliberately
 * quieter. Before this pass both were `text-2xl font-medium` and the screen
 * did not announce its own subject.
 */
function Figure({
	label,
	value,
	emphasis = "reference",
	note,
}: {
	label: string;
	value: string;
	emphasis?: "primary" | "reference";
	note?: string;
}) {
	return (
		<div className="space-y-1.5">
			<div className="eyebrow">{label}</div>
			<div
				className={cn(
					"num leading-none",
					emphasis === "primary"
						? "text-4xl font-semibold tracking-tight"
						: "text-2xl font-medium text-muted-foreground",
				)}
			>
				{value}
			</div>
			{note && <div className="text-xs text-muted-foreground">{note}</div>}
		</div>
	);
}

/**
 * The organisation whose submission is under review, stated plainly.
 *
 * When SLW filed it, SLW's own lockup sits beside the sentence — see the
 * co-branding rule in `components/brand.tsx`. When a TWD administrator encoded
 * it on SLW's behalf, the mark is deliberately withheld: the artwork would
 * assert that SLW filed this, and they did not. That case gets words only, and
 * the words say exactly what happened.
 */
function SubmitterAttribution({
	name,
	role,
	orgName,
	isSlw,
	encodedOnBehalf,
	submittedAt,
	daysWaiting,
}: {
	name: string;
	role: string;
	orgName: string;
	isSlw: boolean;
	encodedOnBehalf: boolean;
	submittedAt: Date | null;
	daysWaiting: number | null;
}) {
	const timing = (
		<>
			{submittedAt && (
				<>
					{" Filed "}
					<span className="num">{formatDate(submittedAt)}</span>
					{daysWaiting !== null && daysWaiting > 0 && (
						<>
							{", waiting "}
							{daysWaiting} {daysWaiting === 1 ? "day" : "days"} for a decision
						</>
					)}
					.
				</>
			)}
		</>
	);

	if (encodedOnBehalf) {
		return (
			<div className="rounded-lg border bg-muted/30 px-4 py-3 text-sm leading-relaxed text-pretty">
				Encoded by <span className="font-medium">{name}</span> ({role},{" "}
				{orgName}) on South Luzon Water&rsquo;s behalf, because SLW could not
				file it themselves. The figures are SLW&rsquo;s; the act of entering
				them is recorded against {name.split(" ")[0]}.{timing}
			</div>
		);
	}

	if (!isSlw) {
		return (
			<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
				Filed by <span className="font-medium text-foreground">{name}</span> (
				{role}, {orgName}).{timing}
			</p>
		);
	}

	return (
		<SlwAttribution>
			Filed by <span className="font-medium">{name}</span>, {role} at{" "}
			{orgName} — the joint-venture partner carrying out these works.{timing}
		</SlwAttribution>
	);
}

export default async function ReviewReportPage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const review = await getReportForReview(id);

	// Not awaiting a decision, or not the reviewer's to take. The read-only
	// record decides what this caller may see of it — including nothing.
	if (!review) redirect(`/reports/${id}`);

	const evidence = await getReportAttachments(id);

	const { report, actual, planned, variance, trajectory, history } = review;
	const values = reportValuesFrom(report);
	const project = report.project;

	return (
		<PageShell width="medium">
			<PageHeader
				back={{ href: "/review", label: "Reports awaiting review" }}
				title={`${project.name} · ${formatPeriod(report.period)}`}
				description={`${project.location} · ${project.contractor}`}
			/>

			<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
				<ReportStatusBadge status={report.status} />
				{review.encodedOnBehalf && <EncodedOnBehalfBadge />}
				{review.isResubmission && (
					<StatusPill
						tone="quiet"
						title="This report was returned before and has been resubmitted"
					>
						Resubmitted after return
					</StatusPill>
				)}
			</div>

			{/*
			  WHO FILED THIS. The General Manager is about to put a decision
			  against a named organisation, so that organisation is named — with
			  its own mark, because here SLW is the SUBJECT of the record rather
			  than a co-owner of the system. This is the one screen where the SLW
			  artwork earns its place; it never appears in the header.
			*/}
			<SubmitterAttribution
				name={report.submittedBy.name}
				role={ROLE_LABELS[report.submittedBy.role]}
				orgName={report.submittedBy.org.name}
				isSlw={report.submittedBy.org.type === "SLW"}
				encodedOnBehalf={review.encodedOnBehalf}
				submittedAt={report.submittedAt}
				daysWaiting={review.daysWaiting}
			/>

			{/*
			  ANSWER FIRST. The General Manager arrives here to decide, often with
			  minutes to spare, so the verdict is the largest thing on the screen
			  and the figures it rests on sit underneath it as evidence. Direction
			  is in the words and in the arrow; colour is the third signal.
			*/}
			<Card>
				<CardHeader>
					<CardTitle>{formatPeriod(report.period)} against plan</CardTitle>
				</CardHeader>
				<CardContent className="space-y-5">
					<MetricDeltaText delta={variance} size="headline" />

					<div className="grid gap-6 border-t pt-5 sm:grid-cols-2 sm:gap-10">
						<Figure
							label={`${PRIMARY_METRIC.label} reported`}
							value={formatReportValue(PRIMARY_METRIC, actual)}
							emphasis="primary"
							note={`As submitted by ${review.encodedOnBehalf ? "Tanauan Water District on South Luzon Water's behalf" : report.submittedBy.org.name}.`}
						/>
						<Figure
							label="Planned for this period"
							value={planned ? formatReportValue(PRIMARY_METRIC, planned) : "—"}
							note={
								planned
									? "From the baseline fixed when the project was registered."
									: "This period has no figure in the planned baseline."
							}
						/>
					</div>
				</CardContent>
			</Card>

			{report.isCorrection && (
				<section
					aria-labelledby="correction-heading"
					className="rounded-xl border border-status-returned-foreground/25 bg-status-returned p-5 text-status-returned-foreground"
				>
					<h2 id="correction-heading" className="text-sm font-semibold tracking-tight">
						Declared as a correction of approved figures
					</h2>
					<p className="mt-1.5 text-sm leading-relaxed text-pretty">
						The submitter reported a figure below a period Tanauan Water District
						has already approved
						{review.previousApproved && (
							<>
								{" "}
								({formatPeriod(review.previousApproved.period)} at{" "}
								{formatReportValue(
									PRIMARY_METRIC,
									review.previousApproved.actual,
								)}
								)
							</>
						)}
						, and gave this reason:
					</p>
					<blockquote className="mt-3 border-l-2 border-current/30 pl-3 text-sm leading-relaxed whitespace-pre-line">
						{report.correctionReason?.trim() || "No reason was recorded."}
					</blockquote>
				</section>
			)}

			<Card>
				<CardHeader>
					<CardTitle>What was reported</CardTitle>
				</CardHeader>
				<CardContent>
					<dl className="space-y-5">
						{REPORT_FIELDS.filter(
							(field) => field.name !== PRIMARY_METRIC.name,
						).map((field) => (
							<div key={field.name}>
								<dt className="eyebrow">{field.label}</dt>
								<dd className="mt-1.5 max-w-prose text-sm leading-relaxed whitespace-pre-line text-pretty">
									{formatReportValue(field, values[field.name])}
								</dd>
							</div>
						))}
					</dl>
				</CardContent>
			</Card>

			{/* Evidence sits with the figures, above the decision — not behind a
			    navigation step the reviewer has to come back from. */}
			<Card>
				<CardHeader>
					<CardTitle>Supporting files</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3">
					<AttachmentList
						attachments={evidence.attachments}
						emptyMessage="South Luzon Water attached no supporting files to this report. The figures stand on their own — weigh that in your decision."
					/>
					{evidence.attachments.length > 0 && (
						<p className="text-xs text-muted-foreground">
							Files open in a new tab, so your place on this screen is kept.
						</p>
					)}
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Trajectory</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3">
					<p className="text-sm text-muted-foreground">
						{trajectory.length === 1
							? "No earlier period of this project has been approved yet, so this figure has no approved history behind it."
							: "Approved periods of this project, with the period under review at the foot."}
					</p>
					<TrajectoryTable rows={trajectory} />
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Project</CardTitle>
				</CardHeader>
				<CardContent>
					<dl className="grid gap-x-10 gap-y-5 sm:grid-cols-2">
						<div>
							<dt className="eyebrow">Location</dt>
							<dd className="mt-1 text-sm">{project.location}</dd>
						</div>
						<div>
							<dt className="eyebrow">Contractor</dt>
							<dd className="mt-1 text-sm">{project.contractor}</dd>
						</div>
						<div>
							<dt className="eyebrow">Contract budget</dt>
							<dd className="num mt-1 text-sm">{formatPeso(project.budget)}</dd>
						</div>
						<div>
							<dt className="eyebrow">Target completion</dt>
							<dd className="mt-1 text-sm">
								<span className="num">
									{formatDate(project.targetCompletionDate)}
								</span>
								{project.originalTargetCompletionDate && (
									<span className="ml-2 text-xs text-muted-foreground">
										revised from{" "}
										<span className="num">
											{formatDate(project.originalTargetCompletionDate)}
										</span>
									</span>
								)}
							</dd>
						</div>
					</dl>
				</CardContent>
			</Card>

			{history.length > 0 && (
				<Card>
					<CardHeader>
						<CardTitle>Earlier decisions on this report</CardTitle>
					</CardHeader>
					<CardContent>
						<ReviewTrail entries={history} />
					</CardContent>
				</Card>
			)}

			<ReviewDecision
				reportId={report.id}
				projectName={project.name}
				period={report.period}
				actual={actual}
				planned={planned}
				varianceText={variance?.text ?? null}
				submitterOrg={
					review.encodedOnBehalf ? "South Luzon Water" : report.submittedBy.org.name
				}
			/>
		</PageShell>
	);
}
