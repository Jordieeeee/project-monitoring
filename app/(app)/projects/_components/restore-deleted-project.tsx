"use client";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/form-alert";
import { restoreDeletedProject } from "@/lib/server/projects/trash-actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";

export function RestoreDeletedProject({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [state, submit, pending] = useActionState(restoreDeletedProject.bind(null, projectId), EMPTY_ACTION_STATE);
  return <form action={submit} aria-busy={pending}>
    <Button type="submit" size="sm" variant="outline" disabled={pending} aria-label={`Restore ${projectName} from Trash`}>{pending ? "Restoring…" : "Restore"}</Button>
    {state.formError && <FormAlert>{state.formError}</FormAlert>}
  </form>;
}
