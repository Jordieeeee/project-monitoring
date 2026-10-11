"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { FileUp, Upload, X } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/form-alert";
import { MAX_ATTACHMENT_BYTES, formatFileSize } from "@/lib/attachments";
import { uploadDocument } from "@/lib/server/documents/actions";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";

const accept = ".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx";
// getRandomValues remains available on HTTP LAN origins, unlike randomUUID.
function newOperationId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
export function UploadFields({ projectId, projectTitle: initialProjectTitle = "", documentId, currentVersion = 0, operationId: initialOperation, setupMessage }: {
  projectId?: string; projectTitle?: string; documentId?: string; currentVersion?: number; operationId: string; setupMessage?: string;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const attempt = useRef<{ fingerprint: string; operationId: string } | null>(null);
  const [showFeedback, setShowFeedback] = useState(true);
  const [state, submit, pending] = useActionState(async (previous: typeof EMPTY_ACTION_STATE, data: FormData) => {
    setShowFeedback(true);
    const selected = data.get("file");
    if (selected instanceof File) attempt.current = { fingerprint: `${data.get("projectTitle")}:${data.get("title")}:${selected.name}:${selected.size}:${selected.lastModified}`, operationId: String(data.get("operationId")) };
    try { return await uploadDocument(previous, data); }
    catch {
      return { ok: false, formError: "This upload could not be confirmed. Check the project documents before retrying. If your session expired, sign in again." };
    }
  }, EMPTY_ACTION_STATE);
  const [title, setTitle] = useState("");
  const [projectTitle, setProjectTitle] = useState(initialProjectTitle);
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [operationId, setOperationId] = useState(initialOperation);
  useEffect(() => {
    if (!state.ok) return;
    form.current?.dispatchEvent(new Event("twd:form-saved", { bubbles: true }));
  }, [state]);

  function choose(candidate?: File) {
    setError(""); setFile(null); setShowFeedback(false);
    if (!candidate) return;
    if (!candidate.size || candidate.size > MAX_ATTACHMENT_BYTES) {
      setError("Choose a non-empty file of at most 20 MiB.");
      if (input.current) input.current.value = "";
      return;
    }
    if (!/\.(pdf|jpe?g|png|webp|docx|xlsx)$/i.test(candidate.name)) {
      setError("Use PDF, JPEG, PNG, WebP, DOCX or XLSX.");
      if (input.current) input.current.value = "";
      return;
    }
    setFile(candidate);
    const fingerprint = `${projectTitle}:${title || (!documentId ? candidate.name.replace(/\.[^.]+$/, "").slice(0, 180) : "")}:${candidate.name}:${candidate.size}:${candidate.lastModified}`;
    setOperationId(attempt.current?.fingerprint === fingerprint && !state.ok ? attempt.current.operationId : newOperationId());
    if (!title && !documentId) setTitle(candidate.name.replace(/\.[^.]+$/, "").slice(0, 180));
  }

  function reset() {
    if (input.current) input.current.value = "";
    setFile(null); setTitle(""); setNote(""); setDescription(""); setProjectTitle(initialProjectTitle); setError(""); setDragging(false);
    setShowFeedback(false);
    setOperationId(newOperationId());
    attempt.current = null;
    setTimeout(() => form.current?.dispatchEvent(new Event("twd:form-saved", { bubbles: true })), 0);
  }

  return <form ref={form} action={submit} data-track-changes aria-busy={pending} className="space-y-4"
    onReset={() => { setFile(null); }}>
    {setupMessage && <div role="status" className="rounded-lg border bg-secondary p-4 text-sm leading-relaxed">
      <p className="font-medium">Backend setup needed</p><p className="mt-1">{setupMessage}</p>
      <p className="mt-2">You can prepare the details below. Uploads will be checked again when submitted. Existing documents remain accessible.</p>
    </div>}
    <fieldset disabled={pending} className="space-y-4">
      <input type="hidden" name="projectId" value={projectId ?? ""} />
      <input type="hidden" name="documentId" value={documentId ?? ""} />
      <input type="hidden" name="expectedVersion" value={currentVersion} />
      <input type="hidden" name="operationId" value={operationId} />
      <label className="block space-y-2 text-sm" htmlFor={`${id}-project`}>
        <span>Project Title <span aria-hidden="true">*</span></span><Input id={`${id}-project`} name="projectTitle" required maxLength={200} readOnly={!!projectId} value={projectTitle} onChange={e => { setProjectTitle(e.target.value); setOperationId(newOperationId()); attempt.current = null; }} placeholder="e.g. Balete transmission line replacement" />
        <p className="text-xs text-muted-foreground">{projectId ? "This document stays in its current project." : "An exact matching title uses its existing project. A new title creates a project when the upload succeeds."}</p>
      </label>
      {!documentId && <label className="block space-y-2 text-sm" htmlFor={`${id}-title`}>
        <span>Document Title <span aria-hidden="true">*</span></span><Input id={`${id}-title`} name="title" required maxLength={180} value={title} onChange={e => { setTitle(e.target.value); setOperationId(newOperationId()); attempt.current = null; }} placeholder="e.g. October site progress report" />
      </label>}
      <div className={`rounded-xl border-2 border-dashed p-5 ${dragging ? "border-primary bg-secondary" : "border-border bg-muted/30"}`}
        onDragOver={e => { e.preventDefault(); if (!pending) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => {
          e.preventDefault(); setDragging(false);
          if (pending) return;
          if (e.dataTransfer.files.length !== 1) { setError("Choose one document at a time."); return; }
          if (!input.current) return;
          input.current.files = e.dataTransfer.files;
          choose(e.dataTransfer.files[0]);
          input.current.dispatchEvent(new Event("change", { bubbles: true }));
        }}>
        <Upload aria-hidden className="mb-3 size-6 text-primary" />
        <label htmlFor={`${id}-file`} className="block text-sm font-medium">Choose a document or drop it here</label>
        <Input ref={input} id={`${id}-file`} name="file" type="file" required accept={accept} className="mt-3 bg-card" aria-describedby={`${id}-hint ${id}-selection`} aria-invalid={!!error} onChange={e => choose(e.target.files?.[0])} />
        <p id={`${id}-hint`} className="mt-3 text-xs leading-relaxed text-muted-foreground">PDF, JPEG, PNG, WebP, DOCX or XLSX · Maximum 20 MiB. Encrypted files cannot be accepted. Server inspection and malware scanning run before publication.</p>
        <div id={`${id}-selection`} aria-live="polite" className="mt-3">
          {file && <div className="flex items-start gap-2 rounded-lg border bg-card p-3 text-sm"><FileUp aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" /><p className="min-w-0 flex-1 break-words">{file.name}<span className="mt-1 block text-xs text-muted-foreground">{formatFileSize(file.size)}</span></p><Button type="button" size="icon" variant="ghost" aria-label="Remove selected file" onClick={() => { if (input.current) input.current.value = ""; setFile(null); }}><X aria-hidden /></Button></div>}
        </div>
      </div>
      {documentId && <label className="block space-y-2 text-sm" htmlFor={`${id}-note`}><span>Reason for replacement</span><Input id={`${id}-note`} name="replacementNote" required minLength={3} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></label>}
      <label className="block space-y-2 text-sm" htmlFor={`${id}-description`}><span>Description <span className="text-muted-foreground">(optional)</span></span><Textarea id={`${id}-description`} name="description" maxLength={2000} value={description} onChange={e => setDescription(e.target.value)} placeholder="Automatically generated after upload, or enter a description manually." /><p className="text-xs leading-relaxed text-muted-foreground">Local processing reads text and scans for text in images. Check the result for accuracy. For photos without readable text, provide a manual description. A manual entry is preserved.</p></label>
      <p className="text-xs text-muted-foreground">Files are stored centrally on the backend PC. Existing document versions are preserved.</p>
    </fieldset>
    {error && <FormAlert>{error}</FormAlert>}
    {showFeedback && state.formError && <FormAlert>{state.formError} Select the file again before retrying.</FormAlert>}
    {showFeedback && state.ok && <p role="status" className="rounded-lg border bg-secondary p-3 text-sm">{state.message || "Document saved."} The document is available to authorized GM and Admin users.</p>}
    {pending && <div role="status" className="space-y-2 text-sm"><p>Uploading and checking your document. Keep this page open.</p><progress aria-label="Document upload and safety check" className="h-2 w-full accent-primary" /></div>}
    <div className="flex flex-wrap gap-3"><Button type="submit" disabled={pending || !!error}>{pending ? "Uploading and checking…" : documentId ? "Upload replacement version" : "Upload document"}</Button><Button type="button" variant="outline" disabled={pending} onClick={reset}>Cancel</Button></div>
  </form>;
}
