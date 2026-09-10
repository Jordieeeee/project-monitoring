import Link from "next/link";

import {
	DataTable,
	RecordCard,
	RecordCardList,
	RowTh,
	Td,
	Th,
} from "@/components/data-table";
import { formatPeso } from "@/lib/money";
import {
	canArchiveProject,
	canChangeProjectLifecycle,
	canRestoreProject,
} from "@/lib/project-lifecycle";
import { formatDate } from "@/lib/periods";
import {
	countProjectsByStatus,
	listProjects,
	visibleStatusesFor,
} from "@/lib/server/projects/queries";

import { LinkButton } from "@/components/link-button";
import { PageHeader, PageShell } from "../_components/page-shell";
import { ArchiveProjectDialog } from "./_components/archive-project-dialog";
import { EmptyState } from "./_components/empty-state";
import { ProjectStatusBadge } from "./_components/project-status-badge";
import { RestoreProjectDialog } from "./_components/restore-project-dialog";
import { StatusFilter } from "./_components/status-filter";

export const metadata = { title: "Project registry" };

export default async function ProjectsPage({
	searchParams,
}: {
	searchParams: Promise<{ status?: string }>;
}) {
	const { status } = await searchParams;
	const { user, projects } = await listProjects({ status });
	const counts = await countProjectsByStatus();

	const isAdmin = user.role === "ADMIN";
	/*
	  ARCHIVING IS REACHABLE FROM THE ROW, not only from the project's own page.
	  It was on the detail screen alone, so the Archived tab could sit at zero
	  forever while its own control was two clicks away behind a project nobody
	  had opened — the tab named a capability the screen never offered.
	*/
	const canRetire = canChangeProjectLifecycle(user.role);
	// "Read-only" has to mean it. A GM can retire and restore projects, so the
	// sentence now describes what this particular reader can actually do.
	const isReadOnly = !isAdmin && !canRetire;
	const registryIsEmpty = counts.ALL === 0;

	/** The row control for one project, or nothing if this reader has none. */
	function lifecycleAction(project: (typeof projects)[number], compact: boolean) {
		const subject = { role: user.role, status: project.status };
		const size = compact ? ("sm" as const) : ("default" as const);
		if (canArchiveProject(subject)) {
			return (
				<ArchiveProjectDialog
					projectId={project.id}
					projectName={project.name}
					hasReports={project._count.reports > 0}
					label="Archive"
					size={size}
				/>
			);
		}
		if (canRestoreProject(subject)) {
			return (
				<RestoreProjectDialog
					projectId={project.id}
					projectName={project.name}
					label="Restore"
					size={size}
				/>
			);
		}
		return null;
	}

	return (
		<PageShell>
			<PageHeader
				title="Project registry"
				description={
					isReadOnly
						? "Water infrastructure projects monitored by Tanauan Water District. Your access is read-only."
						: "Water infrastructure projects monitored by Tanauan Water District."
				}
				actions={
					isAdmin ? (
						<LinkButton href="/projects/new">Register project</LinkButton>
					) : null
				}
			/>

			{!registryIsEmpty && (
				<StatusFilter
					statuses={visibleStatusesFor(user.role)}
					active={status ?? "ALL"}
					counts={counts}
				/>
			)}

			{registryIsEmpty ? (
				<EmptyState
					title="No projects registered yet"
					action={
						isAdmin ? (
							<LinkButton href="/projects/new">Register the first project</LinkButton>
						) : null
					}
				>
					<p>
						A project is one contracted work item — a pipe replacement, a
						treatment facility, a batch of service connections — with its
						contractor, budget and schedule.
					</p>
					<p>
						Each project carries a <strong>planned baseline</strong>: the
						cumulative accomplishment expected by the end of every reporting
						period. Progress reports are measured against it, so a project
						cannot be reported on until it is registered here.
					</p>
					{!isAdmin && (
						<p>
							An administrator has not registered any projects yet. They will
							appear here once registered.
						</p>
					)}
				</EmptyState>
			) : projects.length === 0 ? (
				<EmptyState
					title="No projects match this filter"
					action={
						<LinkButton href="/projects" variant="outline">
							Show all projects
						</LinkButton>
					}
				>
					<p>
						There are {counts.ALL} projects in the registry, but none with this
						status.
					</p>
					{/*
					  WHAT THE STATUS MEANS, not just that nothing has it. An empty
					  filter tab is where somebody asks "what is this section for?", and
					  a screen that answers only "no results" makes them go and ask a
					  person instead. Both sentences below are true of the code as it
					  stands, including the uncomfortable half of the COMPLETED one.
					*/}
					{status === "ARCHIVED" && (
						<p>
							Archiving takes a project out of day-to-day monitoring without
							deleting it — nothing in this system is ever deleted, and an
							archived project can be put back with <strong>Restore</strong>.{" "}
							{canRetire ? (
								<>
									Use <strong>Archive</strong> at the end of any row on the{" "}
									<strong>Ongoing</strong> tab, or open the project and archive
									it from its own page.
								</>
							) : (
								<>
									Only an administrator or the General Manager can archive a
									project, which is why that control is not on your screen.
								</>
							)}
						</p>
					)}
					{status === "COMPLETED" && (
						<p>
							A completed project is one whose works have finished. Nothing in
							the system sets this status yet — there is no &ldquo;mark as
							completed&rdquo; action anywhere — so this tab will read zero
							until one is built.
						</p>
					)}
				</EmptyState>
			) : (
				<>
				{/* Registry on a phone. Same records, same order, same status pill. */}
				<RecordCardList label="Every water infrastructure project monitored by Tanauan Water District">
					{projects.map((project) => (
						<RecordCard
							key={project.id}
							title={
								<Link
									href={`/projects/${project.id}`}
									className="rounded-sm underline-offset-4 after:absolute after:inset-0 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
								>
									{project.name}
								</Link>
							}
							subtitle={project.location}
							badges={<ProjectStatusBadge status={project.status} />}
							fields={[
								{
									label: "Contract budget",
									wide: true,
									value: (
										<span className="num font-medium">
											{formatPeso(project.budget)}
										</span>
									),
								},
								{ label: "Contractor", value: project.contractor },
								{
									label: "Target completion",
									value: (
										<span className="num">
											{formatDate(project.targetCompletionDate)}
										</span>
									),
								},
							]}
							note={
								project.originalTargetCompletionDate ? (
									<>
										Target completion revised from{" "}
										<span className="num">
											{formatDate(project.originalTargetCompletionDate)}
										</span>
										.
									</>
								) : undefined
							}
							action={lifecycleAction(project, false)}
						/>
					))}
				</RecordCardList>

				<DataTable
					caption={
						canRetire
							? "Every water infrastructure project monitored by Tanauan Water District, with its contractor, contract budget, target completion date, lifecycle status and the control that archives or restores it."
							: "Every water infrastructure project monitored by Tanauan Water District, with its contractor, contract budget, target completion date and lifecycle status."
					}
					head={
						<>
							<Th>Project</Th>
							<Th>Contractor</Th>
							<Th align="right">Contract budget</Th>
							<Th>Target completion</Th>
							<Th>Status</Th>
							{canRetire && (
								<Th align="right">
									<span className="sr-only">Registry actions</span>
								</Th>
							)}
						</>
					}
				>
					{projects.map((project) => (
						/*
						  THE WHOLE ROW OPENS THE PROJECT. `relative` here plus
						  `after:absolute after:inset-0` on the title's link stretches
						  that ONE link over the row — no click handler, no second tab
						  stop, and middle-click and "open in new tab" keep working,
						  which a JS row handler would have taken away. The existing
						  hover fill is what says the row is pressable.

						  🟡 The trade is text selection: the overlay sits above the
						  cells, so a budget figure can no longer be swiped and copied.
						  Accepted because opening the record is the overwhelmingly
						  common intent, and the figure is on the project page too.
						*/
						<tr
							key={project.id}
							className="relative border-b transition-colors duration-(--duration-fast) last:border-b-0 hover:bg-muted/40"
						>
							<RowTh className="max-w-sm">
								<Link
									href={`/projects/${project.id}`}
									className="rounded-sm font-medium text-balance underline-offset-4 transition-colors duration-(--duration-fast) after:absolute after:inset-0 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
								>
									{project.name}
								</Link>
								<span className="mt-0.5 block text-xs text-muted-foreground">
									{project.location}
								</span>
							</RowTh>
							<Td muted>{project.contractor}</Td>
							<Td align="right" num className="font-medium">
								{formatPeso(project.budget)}
							</Td>
							<Td num>
								{formatDate(project.targetCompletionDate)}
								{project.originalTargetCompletionDate && (
									<span className="mt-0.5 block font-sans text-xs text-muted-foreground">
										Revised from{" "}
										<span className="num">
											{formatDate(project.originalTargetCompletionDate)}
										</span>
									</span>
								)}
							</Td>
							<Td>
								<ProjectStatusBadge status={project.status} />
							</Td>
							{canRetire && (
								<Td align="right">
									{/*
									  🔴 `relative z-10` IS LOAD-BEARING, not decoration.
									  The row's title link stretches itself over every cell
									  with `after:absolute after:inset-0`, and hit-testing
									  follows paint order: that pseudo-element is a positioned
									  descendant with `z-index: auto` (CSS 2.1 Appendix E
									  step 8), while a plain button in this cell is
									  non-positioned inline content (step 7) and therefore
									  paints UNDERNEATH it — pressing "Archive" would open the
									  project instead. A positive z-index lifts the wrapper to
									  step 9, above the overlay. Do not remove it while the
									  row is click-through.
									*/}
									<div className="relative z-10 flex justify-end">
										{lifecycleAction(project, true)}
									</div>
								</Td>
							)}
						</tr>
					))}
				</DataTable>
				</>
			)}
		</PageShell>
	);
}
