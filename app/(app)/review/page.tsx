import { AccessNotice } from "@/components/access-notice";
import { getReviewQueue } from "@/lib/server/review/queries";

import {
	PageHeader,
	PageShell,
	SectionHeading,
} from "../_components/page-shell";
import { EmptyState } from "../projects/_components/empty-state";
import { QueueCards, QueueTable } from "./_components/queue-table";

export const metadata = { title: "Review" };

export default async function ReviewPage() {
	const { user, isReviewer, isTwd, pending, approved } = await getReviewQueue();

	if (!isTwd) {
		return (
			<PageShell width="narrow">
				<AccessNotice
					title="Review is TWD's side of the process"
					body="Progress reports are reviewed by the Tanauan Water District General Manager. You will see the outcome of every report your organisation submits — including any comment sent back with it — on your own reports screen."
					backHref="/reports"
					backLabel="Back to progress reports"
				/>
			</PageShell>
		);
	}

	return (
		<PageShell>
			<PageHeader
				title={isReviewer ? "Reports awaiting your review" : "Approved reports"}
				description={
					isReviewer
						? "Each report is South Luzon Water's account of one period. Approving it makes it part of Tanauan Water District's official record."
						: "Progress reports the General Manager has approved. These are Tanauan Water District's official record of the works."
				}
			/>

			{isReviewer &&
				(pending.length === 0 ? (
					<EmptyState title="Nothing awaiting review">
						<p>
							Every progress report South Luzon Water has submitted has been
							decided. New submissions appear here in the order they arrive,
							oldest first.
						</p>
					</EmptyState>
				) : (
					<section aria-labelledby="queue-heading" className="space-y-3">
						<SectionHeading
							id="queue-heading"
							title="Awaiting a decision"
							meta={`${pending.length} ${pending.length === 1 ? "report" : "reports"}, oldest submission first`}
						/>
						<QueueCards
							rows={pending}
							variant="pending"
							caption="Progress reports submitted by South Luzon Water and waiting for a decision, oldest first"
						/>
						<QueueTable
							rows={pending}
							variant="pending"
							caption="Progress reports submitted by South Luzon Water and waiting for a decision, oldest first"
						/>
					</section>
				))}

			<section aria-labelledby="approved-heading" className="space-y-3">
				<SectionHeading
					id="approved-heading"
					title={isReviewer ? "Recently approved" : "The official record"}
					meta={
						approved.length > 0
							? `${approved.length} ${approved.length === 1 ? "report" : "reports"}, most recent first`
							: undefined
					}
				/>
				{approved.length === 0 ? (
					<EmptyState title="No reports have been approved yet">
						<p>
							{isReviewer
								? "Reports you approve are listed here, and can be opened at any time. They cannot be edited afterwards."
								: "Once the General Manager approves a progress report it is listed here permanently, and can be opened at any time."}
						</p>
					</EmptyState>
				) : (
					<>
						<QueueCards
							rows={approved}
							variant="approved"
							caption="Progress reports approved by the General Manager, most recently approved first"
						/>
						<QueueTable
							rows={approved}
							variant="approved"
							caption="Progress reports approved by the General Manager, most recently approved first"
						/>
					</>
				)}
			</section>

			{user.role === "ADMIN" && (
				<p className="text-xs text-muted-foreground">
					Approving and returning reports is the General Manager&rsquo;s decision
					alone. Administrators register projects and, when South Luzon Water
					cannot submit, encode reports on their behalf.
				</p>
			)}
		</PageShell>
	);
}
