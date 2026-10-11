"use client";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/form-alert";
import { EMPTY_ACTION_STATE, type ActionState } from "@/lib/types/forms";
export function ActionForm({
  action,
  children,
  label,
  pendingLabel = "Saving…",
  disabled = false,
  confirmMessage,
  variant = "outline",
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  children?: ReactNode;
  label: string;
  pendingLabel?: string;
  disabled?: boolean;
  confirmMessage?: string;
  variant?: "outline" | "default" | "destructive";
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const submitted = useRef<FormData | null>(null);
  const [state, submit, pending] = useActionState(async (previous: ActionState, data: FormData) => {
    submitted.current = data;
    return action(previous, data);
  }, EMPTY_ACTION_STATE);
  useEffect(() => {
    if(state.ok) formRef.current?.dispatchEvent(new Event("twd:form-saved", { bubbles: true }));
    else if(submitted.current && formRef.current) {
      // React resets uncontrolled fields after an action resolves, even on validation failure.
      // Restore metadata; browsers require the user to select a failed-upload file again.
      for(const element of formRef.current.elements) {
        if(!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement)) continue;
        if(!element.name || (element instanceof HTMLInputElement && ["file", "hidden", "submit"].includes(element.type))) continue;
        if(element instanceof HTMLInputElement && ["checkbox", "radio"].includes(element.type)) element.checked = submitted.current.getAll(element.name).includes(element.value);
        else element.value = String(submitted.current.get(element.name) ?? "");
        // Keep the styled picker in sync with its canonical restored select.
        if(element instanceof HTMLSelectElement && element.hasAttribute("data-form-select")) {
          element.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }
    }
  }, [state]);
  return (
    <form ref={formRef} data-track-changes action={submit} aria-busy={pending} className="space-y-3" onSubmit={event => {
      if(confirmMessage && !window.confirm(confirmMessage)) event.preventDefault();
    }}>
      <fieldset disabled={pending || disabled} className="space-y-3">{children}</fieldset>
      {state.formError && <FormAlert>{state.formError}</FormAlert>}
      {state.fieldErrors && <FormAlert>{Object.values(state.fieldErrors).flat().join(" ")}</FormAlert>}
      {state.ok && (
        <p role="status" className="text-sm text-muted-foreground">
          {state.message || "Saved."}
        </p>
      )}
      <Button type="submit" variant={variant} disabled={pending || disabled}>
        {pending ? pendingLabel : label}
      </Button>
    </form>
  );
}
