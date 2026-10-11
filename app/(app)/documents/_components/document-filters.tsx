"use client";
import Form from "next/form";
import { SearchInput } from "@/components/search-input";
import { FormSelect } from "@/components/ui/form-select";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/link-button";
import { FILE_TYPES } from "@/lib/documents";
export function DocumentFilters({ projectId, q, fileType, trash, canTrash }: {
  projectId?: string; q?: string; fileType?: string; trash?: string; canTrash: boolean;
}) {
  const action = projectId ? `/projects/${projectId}` : "/documents";
  return <Form action={action} scroll={false} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(12rem,2fr)_minmax(12rem,1fr)_auto]">
    {projectId && <input type="hidden" name="tab" value="documents" />}
    <label className="text-sm">Search<SearchInput name="q" className="mt-2" placeholder="Document, filename or project" query={q} maxLength={180} /></label>
    <label className="min-w-0 text-sm">File Type<FormSelect name="fileType" className="mt-2" defaultValue={fileType?.toUpperCase() ?? ""} options={[{ value: "", label: "All Files" }, ...Object.entries(FILE_TYPES).map(([value, type]) => ({ value, label: type.label }))]} onChange={e => e.currentTarget.form?.requestSubmit()} /></label>
    <div className="flex min-h-11 flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-1">
      <Button type="submit" variant="outline">Search</Button>
      <LinkButton href={projectId ? `${action}?tab=documents` : action} variant="outline" scroll={false} onClick={event => event.currentTarget.closest("form")?.reset()}>Reset</LinkButton>
      {canTrash && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="trash" value="1" defaultChecked={trash === "1"} onChange={e => e.currentTarget.form?.requestSubmit()} />Trash</label>}
    </div>
  </Form>;
}
