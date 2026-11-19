"use client";
import { useActionState, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FormAlert } from "@/components/form-alert";
import { deleteProject } from "@/lib/server/projects/trash-actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";

/** The trigger names the consequence ("Move to trash"), matching the dialog: nothing is destroyed. */
export function DeleteProjectDialog({ projectId, projectName, size = "default", fromProjectPage = false }: { projectId: string; projectName: string; size?: "default" | "sm"; fromProjectPage?: boolean }) {
  const [requestedOpen, setRequestedOpen] = useState(false);
  const [state, submit, pending] = useActionState(deleteProject.bind(null, projectId), EMPTY_ACTION_STATE);
  return <Dialog open={requestedOpen && !state.ok} onOpenChange={open => { if (!pending) setRequestedOpen(open); }}>
    <DialogTrigger render={<Button variant="ghost" size={size} className="text-destructive hover:bg-destructive/10 hover:text-destructive" />}><Trash2 aria-hidden="true" />Move to trash</DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Move “{projectName}” to trash?</DialogTitle>
        <DialogDescription>This project will move to Project Trash. Its documents and history will be retained.</DialogDescription>
      </DialogHeader>
      <p className="text-sm text-muted-foreground">It will be hidden from project lists, the dashboard and document access. Admin can restore it from Project Trash with its current status.</p>
      {state.formError && <FormAlert>{state.formError}</FormAlert>}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</DialogClose>
        <form action={submit} aria-busy={pending}>
          {fromProjectPage && <input type="hidden" name="from" value="project-page" />}
          <Button type="submit" variant="destructive" disabled={pending}>{pending ? "Moving to trash…" : "Move to trash"}</Button>
        </form>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
