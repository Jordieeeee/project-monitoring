import { FormSelect } from "@/components/ui/form-select";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import type { ProjectDetail } from "@/lib/server/projects/queries";
import { ActionForm } from "@/components/action-form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  saveProjectMetadata,
  saveMilestone,
  changeCompletion,
} from "@/lib/server/projects/internal-actions";
export async function InternalProjectPanel({
  project,
}: {
  project: ProjectDetail;
}) {
  const user = await getCurrentUser();
  const projectId = project.id;
  const editable = user.role === "ADMIN" && project.status !== "ARCHIVED";
  const [milestones, personnel] = await Promise.all([
    prisma.projectMilestone.findMany({
      where: { projectId }, orderBy: { dueDate: "asc" },
      select: { id: true, title: true, dueDate: true, completedAt: true, responsibleId: true, responsible: { select: { name: true } } },
    }),
    editable ? prisma.user.findMany({
      where: {
        status: "ACTIVE",
        role: { in: ["GM", "ADMIN"] },
        org: { type: "TWD" },
      },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }) : Promise.resolve([]),

  ]);
  const personnelOptions = (responsibleId?: string | null, responsibleName?: string) => [
    ...(responsibleId && !personnel.some(person => person.id === responsibleId)
      ? [{ value: responsibleId, label: `${responsibleName ?? "Existing owner"} (inactive)`, disabled: true }] : []),
    { value: "", label: "Unassigned" },
    ...personnel.map(person => ({ value: person.id, label: person.name })),
  ];
  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-lg border bg-card p-5">
        <h2 className="font-semibold">Description and responsibility</h2>
        <p className="text-sm">
          {project.description || "No description provided."}
        </p>
        <p className="text-sm text-muted-foreground">
          Responsible: {project.responsible?.name || "Unassigned"}
        </p>
        {editable && (
          <details><summary className="cursor-pointer list-inside rounded-lg border bg-secondary px-3 py-2 text-sm font-medium text-secondary-foreground hover:bg-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Edit description and responsibility</summary><div className="mt-4">
          <ActionForm
            action={saveProjectMetadata.bind(null, projectId)}
            label="Save description and responsibility"
          >
            <label className="block text-sm">
              Description
              <Textarea
                name="description"
                defaultValue={project.description ?? ""}
                maxLength={4000}
              />
            </label>
            <label className="block text-sm">
              Responsible personnel
              <FormSelect name="responsibleId"
                defaultValue={project.responsibleId ?? ""} options={personnelOptions(project.responsibleId, project.responsible?.name)} />
            </label>
          </ActionForm>
          </div></details>
        )}
      </section>
      <section className="space-y-4 rounded-lg border bg-card p-5">
        <h2 className="font-semibold">Milestones</h2>
        {milestones.map((milestone) => (
          <div key={milestone.id} className="rounded-md border p-4">
            <p className="font-medium">
              {milestone.title} ·{" "}
              {milestone.completedAt ? "Completed" : "Outstanding"}
            </p>
            <p className="text-sm text-muted-foreground">
              Due {milestone.dueDate.toISOString().slice(0, 10)} ·{" "}
              {milestone.responsible?.name || "Unassigned"}
            </p>
            {editable && project.status === "ONGOING" && (
              <details className="mt-3">
                <summary className="cursor-pointer list-inside rounded-lg border bg-secondary px-3 py-2 text-sm font-medium text-secondary-foreground hover:bg-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  Edit milestone
                </summary>
                <ActionForm
                  action={saveMilestone.bind(null, projectId)}
                  label="Save milestone"
                >
                  <input
                    type="hidden"
                    name="milestoneId"
                    value={milestone.id}
                  />
                  <Input
                    name="title"
                    aria-label="Milestone title"
                    defaultValue={milestone.title}
                    minLength={3}
                    maxLength={200}
                    required
                  />
                  <Input
                    type="date"
                    name="dueDate"
                    aria-label="Milestone deadline"
                    defaultValue={milestone.dueDate.toISOString().slice(0, 10)}
                    required
                  />
                  <FormSelect name="responsibleId"
                    aria-label="Responsible personnel"
                    defaultValue={milestone.responsibleId ?? ""} options={personnelOptions(milestone.responsibleId, milestone.responsible?.name)} />
                  <label className="text-sm">
                    <input
                      type="checkbox"
                      name="completed"
                      defaultChecked={Boolean(milestone.completedAt)}
                    />{" "}
                    Completed
                  </label>
                </ActionForm>
              </details>
            )}
          </div>
        ))}
        {!milestones.length && (
          <p className="text-sm text-muted-foreground">
            No milestones recorded. Add milestones when they help organize this project.
          </p>
        )}
        {editable && project.status === "ONGOING" && (
          <details>
            <summary className="cursor-pointer list-inside rounded-lg border bg-secondary px-3 py-2 text-sm font-medium text-secondary-foreground hover:bg-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">Add milestone</summary>
            <ActionForm
              action={saveMilestone.bind(null, projectId)}
              label="Add milestone"
            >
              <label className="block text-sm">
                Title
                <Input name="title" required minLength={3} maxLength={200} />
              </label>
              <label className="block text-sm">
                Deadline
                <Input type="date" name="dueDate" required />
              </label>
              <label className="block text-sm">
                Responsible
                <FormSelect name="responsibleId" options={personnelOptions()} />
              </label>
            </ActionForm>
          </details>
        )}
      </section>
      {editable && (
        <section className="space-y-3 rounded-lg border bg-card p-5">
          <h2 className="font-semibold">Completion</h2>
          <ActionForm
            action={changeCompletion.bind(null, projectId)}
            pendingLabel="Updating project…"
            label={
              project.status === "COMPLETED"
                ? "Reopen project"
                : "Mark completed"
            }
          >
            <input
              type="hidden"
              name="intent"
              value={project.status === "COMPLETED" ? "reopen" : "complete"}
            />
            <label className="block text-sm">
              Reason
              <Input name="reason" required minLength={3} maxLength={1000} />
            </label>
            <p className="text-xs text-muted-foreground">
              Complete outstanding milestones and record a reason before marking the project completed. Reopening preserves its history.
            </p>
          </ActionForm>
        </section>
      )}
    </div>
  );
}
