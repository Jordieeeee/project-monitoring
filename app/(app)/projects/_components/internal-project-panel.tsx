import { CheckCircle2, Circle, CircleAlert, Pencil, Plus } from "lucide-react";
import type { ReactNode } from "react";

import { FormSelect } from "@/components/ui/form-select";
import { getProjectMaintenance } from "@/lib/server/projects/workspace";
import type { ProjectDetail } from "@/lib/server/projects/queries";
import { ActionForm } from "@/components/action-form";
import { StatusPill } from "@/components/status-pill";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { daysFromToday, describeDue, formatDate } from "@/lib/periods";
import { cn } from "@/lib/utils";
import {
	saveProjectMetadata,
	saveMilestone,
	changeCompletion,
} from "@/lib/server/projects/internal-actions";

/** Milestones due within this many days are flagged "Due soon". */
const DUE_SOON_DAYS = 14;

/*
  A disclosure for an in-place edit. The summary is a quiet text button with a
  pencil, not a full-width tinted bar — four milestones used to stack four
  bars reading "Edit milestone", which outweighed the milestones themselves.
*/
function EditDisclosure({ label, srLabel, children, icon = "edit" }: { label: string; srLabel?: string; children: ReactNode; icon?: "edit" | "add" }) {
	const Icon = icon === "add" ? Plus : Pencil;
	return (
		<details className="group/edit">
			<summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-md px-2 text-sm font-medium text-primary hover:bg-secondary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
				<Icon aria-hidden="true" className="size-3.5" />
				{label}
				{srLabel && <span className="sr-only"> {srLabel}</span>}
			</summary>
			<div className="mt-3 rounded-lg border bg-muted/30 p-4">{children}</div>
		</details>
	);
}

function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
	return <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium">{children}</label>;
}

export async function InternalProjectPanel({
	project,
}: {
	project: ProjectDetail;
}) {
	const projectId = project.id;
	const { editable, milestones, personnel } = await getProjectMaintenance(projectId, project.status);
	const personnelOptions = (responsibleId?: string | null, responsibleName?: string) => [
		...(responsibleId && !personnel.some(person => person.id === responsibleId)
			? [{ value: responsibleId, label: `${responsibleName ?? "Existing owner"} (inactive)`, disabled: true }] : []),
		{ value: "", label: "Unassigned" },
		...personnel.map(person => ({ value: person.id, label: person.name })),
	];
	const done = milestones.filter(m => m.completedAt).length;
	const outstanding = milestones.length - done;
	const milestonesEditable = editable && project.status === "ONGOING";

	return (
		<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
			<section id="milestones" aria-labelledby="milestones-heading" className="scroll-mt-24 rounded-xl border bg-card">
				<div className="border-b px-5 py-4">
					<div className="flex flex-wrap items-baseline justify-between gap-2">
						<h2 id="milestones-heading" className="text-base font-semibold tracking-tight">Milestones</h2>
						{milestones.length > 0 && (
							<p className="text-sm text-muted-foreground">
								<span className="num font-medium text-foreground">{done}</span> of <span className="num">{milestones.length}</span> complete
							</p>
						)}
					</div>
					{milestones.length > 0 && (
						<div
							role="progressbar"
							aria-label="Milestones complete"
							aria-valuemin={0}
							aria-valuemax={milestones.length}
							aria-valuenow={done}
							className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"
						>
							<div className="h-full rounded-full bg-primary" style={{ width: `${(done / milestones.length) * 100}%` }} />
						</div>
					)}
				</div>

				{milestones.length > 0 ? (
					<ol className="divide-y">
						{milestones.map((milestone) => {
							const days = daysFromToday(milestone.dueDate);
							const overdue = !milestone.completedAt && days < 0;
							const soon = !milestone.completedAt && days >= 0 && days <= DUE_SOON_DAYS;
							const Icon = milestone.completedAt ? CheckCircle2 : overdue ? CircleAlert : Circle;
							return (
								<li key={milestone.id} className="px-5 py-4">
									<div className="flex items-start gap-3">
										<Icon
											aria-hidden="true"
											className={cn(
												"mt-0.5 size-5 shrink-0",
												milestone.completedAt ? "text-status-completed-foreground" : overdue ? "text-destructive" : "text-muted-foreground",
											)}
										/>
										<div className="min-w-0 flex-1">
											<div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
												<p className={cn("font-medium break-words", milestone.completedAt && "text-muted-foreground")}>{milestone.title}</p>
												{milestone.completedAt ? (
													<StatusPill tone="completed">Completed</StatusPill>
												) : overdue ? (
													<StatusPill tone="overdue">{describeDue(milestone.dueDate)}</StatusPill>
												) : soon ? (
													<StatusPill tone="returned">{describeDue(milestone.dueDate)}</StatusPill>
												) : null}
											</div>
											<p className="mt-0.5 text-sm text-muted-foreground">
												{milestone.completedAt ? `Completed ${formatDate(milestone.completedAt)}` : `Due ${formatDate(milestone.dueDate)}`}
												{" · "}
												{milestone.responsible?.name || "Unassigned"}
											</p>
											{milestonesEditable && (
												<div className="mt-2 -ml-2">
													<EditDisclosure label="Edit" srLabel={`milestone ${milestone.title}`}>
														<ActionForm action={saveMilestone.bind(null, projectId)} label="Save milestone">
															<input type="hidden" name="milestoneId" value={milestone.id} />
															<div>
																<Label htmlFor={`m-${milestone.id}-title`}>Milestone</Label>
																<Input id={`m-${milestone.id}-title`} name="title" defaultValue={milestone.title} minLength={3} maxLength={200} required />
															</div>
															<div className="grid gap-3 sm:grid-cols-2">
																<div>
																	<Label htmlFor={`m-${milestone.id}-due`}>Due date</Label>
																	<Input id={`m-${milestone.id}-due`} type="date" name="dueDate" defaultValue={milestone.dueDate.toISOString().slice(0, 10)} required />
																</div>
																<div>
																	<Label htmlFor={`m-${milestone.id}-owner`}>Responsible</Label>
																	<FormSelect id={`m-${milestone.id}-owner`} name="responsibleId" defaultValue={milestone.responsibleId ?? ""} options={personnelOptions(milestone.responsibleId, milestone.responsible?.name)} />
																</div>
															</div>
															<label className="flex min-h-11 items-center gap-2.5 text-sm font-medium">
																<input type="checkbox" name="completed" defaultChecked={Boolean(milestone.completedAt)} className="size-4 accent-primary" />
																Milestone is complete
															</label>
														</ActionForm>
													</EditDisclosure>
												</div>
											)}
										</div>
									</div>
								</li>
							);
						})}
					</ol>
				) : (
					<p className="px-5 py-6 text-sm text-muted-foreground">
						No milestones yet. Milestones break the project into dated steps, appear on the dashboard when they fall due, and must all be complete before the project can be marked completed.
					</p>
				)}

				{milestonesEditable && (
					<div className="border-t px-5 py-3">
						<div className="-ml-2">
							<EditDisclosure label="Add milestone" icon="add">
								<ActionForm action={saveMilestone.bind(null, projectId)} label="Add milestone" variant="default">
									<div>
										<Label htmlFor="new-milestone-title">Milestone</Label>
										<Input id="new-milestone-title" name="title" required minLength={3} maxLength={200} placeholder="e.g. Pressure test and commissioning" />
									</div>
									<div className="grid gap-3 sm:grid-cols-2">
										<div>
											<Label htmlFor="new-milestone-due">Due date</Label>
											<Input id="new-milestone-due" type="date" name="dueDate" required />
										</div>
										<div>
											<Label htmlFor="new-milestone-owner">Responsible</Label>
											<FormSelect id="new-milestone-owner" name="responsibleId" options={personnelOptions()} />
										</div>
									</div>
								</ActionForm>
							</EditDisclosure>
						</div>
					</div>
				)}
			</section>

			<div className="space-y-6">
				<section aria-labelledby="about-heading" className="rounded-xl border bg-card p-5">
					<h2 id="about-heading" className="text-base font-semibold tracking-tight">About this project</h2>
					<p className={cn("mt-2 text-sm leading-relaxed whitespace-pre-line", !project.description && "text-muted-foreground")}>
						{project.description || "No description yet."}
					</p>
					<dl className="mt-4 border-t pt-3 text-sm">
						<dt className="eyebrow">Responsible</dt>
						<dd className="mt-1 font-medium">{project.responsible?.name || "Unassigned"}</dd>
					</dl>
					{editable && (
						<div className="mt-3 -ml-2">
							<EditDisclosure label="Edit description and owner">
								<ActionForm action={saveProjectMetadata.bind(null, projectId)} label="Save">
									<div>
										<Label htmlFor="project-description">Description</Label>
										<Textarea id="project-description" name="description" defaultValue={project.description ?? ""} maxLength={4000} />
									</div>
									<div>
										<Label htmlFor="project-owner">Responsible</Label>
										<FormSelect id="project-owner" name="responsibleId" defaultValue={project.responsibleId ?? ""} options={personnelOptions(project.responsibleId, project.responsible?.name)} />
									</div>
								</ActionForm>
							</EditDisclosure>
						</div>
					)}
				</section>

				{editable && (
					<section aria-labelledby="completion-heading" className="rounded-xl border bg-card p-5">
						<h2 id="completion-heading" className="text-base font-semibold tracking-tight">
							{project.status === "COMPLETED" ? "Reopen project" : "Mark as completed"}
						</h2>
						{/* Say up front why completing is not possible yet, instead of letting the action refuse. */}
						<p className="mt-1.5 text-sm text-muted-foreground">
							{project.status === "COMPLETED"
								? "Reopening returns the project to Ongoing. Its history is kept."
								: outstanding > 0
									? `${outstanding} ${outstanding === 1 ? "milestone is" : "milestones are"} still open. Complete ${outstanding === 1 ? "it" : "them"} before marking the project completed.`
									: "Record why the project is complete. The reason is kept in the project’s activity."}
						</p>
						{(project.status === "COMPLETED" || outstanding === 0) && (
							<div className="mt-3">
								<ActionForm
									action={changeCompletion.bind(null, projectId)}
									pendingLabel="Updating project…"
									label={project.status === "COMPLETED" ? "Reopen project" : "Mark completed"}
								>
									<input type="hidden" name="intent" value={project.status === "COMPLETED" ? "reopen" : "complete"} />
									<div>
										<Label htmlFor="completion-reason">Reason</Label>
										<Input
											id="completion-reason"
											name="reason"
											required
											minLength={3}
											maxLength={1000}
											placeholder={project.status === "COMPLETED" ? "e.g. Punch-list items found at turnover" : "e.g. Certificate of completion issued 18 Nov 2026"}
										/>
									</div>
								</ActionForm>
							</div>
						)}
					</section>
				)}
			</div>
		</div>
	);
}
