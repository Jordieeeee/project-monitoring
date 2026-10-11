"use client";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FormAlert } from "@/components/form-alert";
import { deleteProject } from "@/lib/server/projects/trash-actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";

export function DeleteProjectDialog({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [requestedOpen, setRequestedOpen] = useState(false);
  const [state, submit, pending] = useActionState(deleteProject.bind(null, projectId), EMPTY_ACTION_STATE);
  return <Dialog open={requestedOpen && !state.ok} onOpenChange={open => { if (!pending) setRequestedOpen(open); }}>
    <DialogTrigger render={<Button variant="outline" size="sm" className="text-destructive hover:text-destructive" aria-label={`Delete ${projectName}`} />}>Delete</DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Delete “{projectName}”?</DialogTitle>
        <DialogDescription>This project will move to Project Trash. Its documents and history will be retained.</DialogDescription>
      </DialogHeader>
      <p className="text-sm text-muted-foreground">It will be hidden from project lists, the dashboard and document access. Admin can restore it from Project Trash with its current status.</p>
      {state.formError && <FormAlert>{state.formError}</FormAlert>}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</DialogClose>
        <form action={submit} aria-busy={pending}>
          <Button type="submit" variant="destructive" disabled={pending}>{pending ? "Deleting…" : "Delete project"}</Button>
        </form>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
