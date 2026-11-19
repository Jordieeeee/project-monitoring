import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ArchiveRestore, Download, Eye, FileClock, Trash2 } from "lucide-react";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { FilePreviewButton } from "@/components/file-preview-dialog";
import { FormSelect } from "@/components/ui/form-select";

import { ActionForm } from "@/components/action-form";
import { AnchorButton } from "@/components/link-button";
import { StatusPill } from "@/components/status-pill";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatFileSize } from "@/lib/attachments";
import { canUploadDocuments, DOCUMENT_CATEGORIES, DOCUMENT_STATE_LABELS, fileTypeLabel } from "@/lib/documents";
import { formatDateTime } from "@/lib/periods";
import { editDocumentDescription, manageDocument } from "@/lib/server/documents/actions";
import { getDocument } from "@/lib/server/documents/queries";
import { previewKindOf } from "@/lib/file-preview";

import { MetaItem, PageHeader, PageShell } from "../../../../_components/page-shell";
import { DescriptionStatus } from "../../../_components/files/description-status";
import { ReplaceFile } from "../../../_components/files/replace-file";
import { hasAdminRights } from "@/lib/internal-access";

export const metadata = { title: "File" };

type Version = NonNullable<Awaited<ReturnType<typeof getDocument>>>["versions"][number];

function previewable(mimeType: string) {
	return previewKindOf(mimeType) !== null;
}

function previewFile(docId: string, title: string, version: Version) {
	const href = `/documents/${docId}/versions/${version.id}`;
	return {
		title,
		mimeType: version.mimeType,
		href,
		downloadHref: `${href}?download=1`,
		meta: `${fileTypeLabel(version.mimeType)} · ${formatFileSize(version.fileSize)} · ${formatDateTime(version.uploadedAt)} · ${version.uploadedBy.name}`,
	};
}

function Card({ id, title, children, className }: { id: string; title: string; children: ReactNode; className?: string }) {
	return (
		<section aria-labelledby={id} className={`rounded-xl border bg-card p-5 ${className ?? ""}`}>
			<h2 id={id} className="text-base font-semibold tracking-tight">{title}</h2>
			<div className="mt-3">{children}</div>
		</section>
	);
}

/** Description, its provenance, and the in-place editor. One block for any version. */
function DescriptionBlock({ docId, version, editable }: { docId: string; version: Version; editable: boolean }) {
	return (
		<div className="space-y-2">
			{version.description
				? <p className="max-w-prose text-sm leading-relaxed break-words whitespace-pre-wrap">{version.description}</p>
				: null}
			<DescriptionStatus state={version.descriptionState} />
			{version.descriptionUpdatedAt && (
				<p className="text-xs text-muted-foreground">Last changed {formatDateTime(version.descriptionUpdatedAt)}</p>
			)}
			{version.descriptionError && <p className="text-xs text-muted-foreground">{version.descriptionError}</p>}
			{editable && (
				<div className="flex flex-wrap items-start gap-2 pt-1">
					<details className="group/edit w-full">
						<summary className="inline-flex min-h-9 cursor-pointer list-none items-center rounded-md px-2 -ml-2 text-sm font-medium text-primary hover:bg-secondary focus-visible:outline-3 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
							{version.description ? "Edit description" : "Write a description"}
						</summary>
						<div className="mt-2">
							<ActionForm action={editDocumentDescription.bind(null, docId, version.id)} label="Save description" variant="default">
								<input type="hidden" name="descriptionRevision" value={version.descriptionRevision} />
								<label className="block text-sm font-medium" htmlFor={`desc-${version.id}`}>Description of version {version.versionNo}</label>
								<Textarea id={`desc-${version.id}`} name="description" defaultValue={version.description ?? ""} required maxLength={2000} placeholder="What is this file? e.g. Signed contract, Darasa–Sambat main, ₱48.5M" />
								<p className="text-xs text-muted-foreground">Your wording replaces the automatic one and is kept. The change is recorded in the project’s activity.</p>
							</ActionForm>
						</div>
					</details>
					{version.backend === "LOCAL" && version.descriptionState === "UNAVAILABLE" && (
						<ActionForm action={editDocumentDescription.bind(null, docId, version.id)} label="Try reading the file again" variant="outline">
							<input type="hidden" name="intent" value="retry" />
							<input type="hidden" name="descriptionRevision" value={version.descriptionRevision} />
						</ActionForm>
					)}
				</div>
			)}
		</div>
	);
}

/*
  DOCUMENT DETAILS (2026-11-19).

  The reader arrives wanting the file or wanting to know what it is. So: the
  file's actions are in the header (Download is the primary action), the
  current version and its description come first, and earlier versions follow
  as a compact list. Replacing and managing the document are secondary and sit
  beside it. Previously every version — current and old — was a full card with
  its own Preview/Download pair and editor, which put the current file's
  description and an obsolete one at the same weight.
*/
export default async function FilePage({ params }: { params: Promise<{ id: string; fileId: string }> }) {
	const { id: projectId, fileId: id } = await params;
	const doc = await getDocument(id);
	if (!doc) notFound();
	// A file is addressed through its own project; a stale or edited URL is corrected, never served under another project's name.
	if (doc.project.id !== projectId) redirect(`/projects/${encodeURIComponent(doc.project.id)}/files/${encodeURIComponent(id)}`);
	const current = doc.versions.find((v) => v.versionNo === doc.currentVersionNo) ?? null;
	const earlier = doc.versions.filter((v) => v.id !== current?.id);
	const canUpload = canUploadDocuments(doc.user.role, doc.project.status);
	const manage = hasAdminRights(doc.user.role) && doc.project.status !== "ARCHIVED";
	const usable = current && current.state === "READY" && !doc.deletedAt;
	const editable = (v: Version) => v.state === "READY" && !doc.deletedAt && canUpload;

	return (
		<PageShell width="medium">
			<PageHeader
				breadcrumbs={[
					{ href: "/projects", label: "Projects" },
					{ href: `/projects?project=${encodeURIComponent(doc.project.id)}`, label: doc.project.name },
				]}
				title={doc.title}
				meta={
					<>
						{doc.deletedAt && <StatusPill tone="neutral">In trash</StatusPill>}
						{current && current.state !== "READY" && <StatusPill tone="returned">{DOCUMENT_STATE_LABELS[current.state]}</StatusPill>}
						<MetaItem label="Category">{DOCUMENT_CATEGORIES[doc.category]}</MetaItem>
						{current && <MetaItem label="Type">{fileTypeLabel(current.mimeType)}</MetaItem>}
						{current && <MetaItem label="Version">{current.versionNo}</MetaItem>}
						{current && <MetaItem label="Size">{formatFileSize(current.fileSize)}</MetaItem>}
					</>
				}
				actions={
					usable && (
						<>
							{previewable(current.mimeType) && (
								<FilePreviewButton variant="outline" file={previewFile(id, doc.title, current)}>
									<Eye aria-hidden="true" />
									Preview
								</FilePreviewButton>
							)}
							<AnchorButton href={`/documents/${id}/versions/${current.id}?download=1`}>
								<Download aria-hidden="true" />
								Download
							</AnchorButton>
						</>
					)
				}
			/>

			{doc.deletedAt && (
				<p className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
					This file was deleted. It is hidden from the project and cannot be downloaded until an administrator restores it.
				</p>
			)}

			<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(16rem,2fr)]">
				<div className="min-w-0 space-y-6">
					{current ? (
						<Card id="current-version" title="Description">
							<DescriptionBlock docId={id} version={current} editable={editable(current)} />
							<dl className="mt-5 grid gap-x-6 gap-y-3 border-t pt-4 text-sm sm:grid-cols-2">
								<div className="min-w-0">
									<dt className="eyebrow">File name</dt>
									<dd className="mt-1 break-words">{current.filename}</dd>
								</div>
								<div>
									<dt className="eyebrow">Uploaded</dt>
									<dd className="mt-1">{current.uploadedBy.name} · {formatDateTime(current.uploadedAt)}</dd>
								</div>
								{current.replacementNote && (
									<div className="sm:col-span-2">
										<dt className="eyebrow">Why this version replaced the last</dt>
										<dd className="mt-1">{current.replacementNote}</dd>
									</div>
								)}
								{current.failureReason && (
									<div className="sm:col-span-2">
										<dt className="eyebrow">Upload problem</dt>
										<dd role="status" className="mt-1">{current.failureReason}</dd>
									</div>
								)}
							</dl>
						</Card>
					) : (
						<Card id="current-version" title="No usable version">
							<p className="text-sm text-muted-foreground">No upload of this file has finished its safety checks. Earlier attempts are listed below.</p>
						</Card>
					)}

					{earlier.length > 0 && (
						<section aria-labelledby="earlier-versions" className="overflow-hidden rounded-xl border bg-card">
							<h2 id="earlier-versions" className="flex items-center gap-2 border-b px-5 py-3.5 text-base font-semibold tracking-tight">
								<FileClock aria-hidden="true" className="size-4.5 text-muted-foreground" />
								Earlier versions <span className="num text-sm font-normal text-muted-foreground">({earlier.length})</span>
							</h2>
							<ol className="divide-y">
								{earlier.map((version) => (
									<li key={version.id} className="px-5 py-4">
										<div className="flex flex-wrap items-start justify-between gap-3">
											<div className="min-w-0">
												<p className="font-medium">
													Version {version.versionNo}
													{version.state !== "READY" && <StatusPill tone="returned" className="ml-2 align-middle">{DOCUMENT_STATE_LABELS[version.state]}</StatusPill>}
												</p>
												<p className="mt-0.5 text-sm break-words text-muted-foreground">{version.filename} · {formatFileSize(version.fileSize)}</p>
												<p className="mt-0.5 text-xs text-muted-foreground">{version.uploadedBy.name} · {formatDateTime(version.uploadedAt)}</p>
												{version.replacementNote && <p className="mt-1.5 text-sm">“{version.replacementNote}”</p>}
												{version.failureReason && <p role="status" className="mt-1.5 text-sm">{version.failureReason}</p>}
											</div>
											{version.state === "READY" && !doc.deletedAt && (
												<div className="flex shrink-0 gap-1">
													{previewable(version.mimeType) && (
														<FilePreviewButton variant="ghost" size="icon" className="size-11" file={previewFile(id, `${doc.title} — version ${version.versionNo}`, version)} aria-label={`Preview version ${version.versionNo}`} title="Preview">
															<Eye aria-hidden="true" />
														</FilePreviewButton>
													)}
													<AnchorButton variant="ghost" size="icon" className="size-11" href={`/documents/${id}/versions/${version.id}?download=1`} aria-label={`Download version ${version.versionNo}`} title="Download">
														<Download aria-hidden="true" />
													</AnchorButton>
												</div>
											)}
										</div>
										{version.state === "READY" && (
											<details className="mt-2">
												<summary className="inline-flex min-h-9 cursor-pointer list-none items-center rounded-md px-2 -ml-2 text-sm font-medium text-primary hover:bg-secondary focus-visible:outline-3 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
													Description of this version
												</summary>
												<div className="mt-2">
													<DescriptionBlock docId={id} version={version} editable={editable(version)} />
												</div>
											</details>
										)}
									</li>
								))}
							</ol>
						</section>
					)}
				</div>

				<div className="space-y-6">
					{canUpload && !doc.deletedAt && (
						<Card id="replace" title="Replace with a new version">
							<p className="mb-4 text-sm text-muted-foreground">
								The new file becomes the current version. Version {doc.currentVersionNo || 1} stays on record and can still be downloaded.
							</p>
							<ReplaceFile projectId={doc.project.id} projectName={doc.project.name} documentId={id} currentVersion={doc.currentVersionNo} />
						</Card>
					)}
					{manage && (
						<Card id="manage" title="Manage file">
							<div className="space-y-5">
								{!doc.deletedAt && (
									<ActionForm action={manageDocument.bind(null, id)} label="Save details">
										<input type="hidden" name="intent" value="edit" />
										<div>
											<label className="mb-1.5 block text-sm font-medium" htmlFor="document-title">Name</label>
											<Input id="document-title" name="title" defaultValue={doc.title} required maxLength={180} />
										</div>
										<div>
											<label className="mb-1.5 block text-sm font-medium" htmlFor="document-category">Category</label>
											<FormSelect id="document-category" name="category" defaultValue={doc.category} options={Object.entries(DOCUMENT_CATEGORIES).map(([value, label]) => ({ value, label }))} />
										</div>
									</ActionForm>
								)}
								<div className="border-t pt-4">
									<p className="mb-3 text-xs text-muted-foreground">
										{doc.deletedAt ? "Restoring puts the file and all its versions back in the project." : "Every version is kept. An administrator can restore it from the project’s Recently deleted list."}
									</p>
									{doc.deletedAt ? (
										<ConfirmActionDialog
											key="restore"
											action={manageDocument.bind(null, id)}
											hidden={{ intent: "restore" }}
											trigger={<><ArchiveRestore aria-hidden="true" />Restore file</>}
											title={`Restore “${doc.title}”?`}
											description="It returns to the project’s files with every version, and can be downloaded again."
											confirmLabel="Restore file"
											pendingLabel="Restoring…"
										/>
									) : (
										<ConfirmActionDialog
											key="delete"
											action={manageDocument.bind(null, id)}
											hidden={{ intent: "delete" }}
											destructive
											triggerVariant="ghost"
											trigger={<><Trash2 aria-hidden="true" />Delete file</>}
											title={`Move “${doc.title}” to trash?`}
											description="It is hidden from lists, search and the dashboard, and cannot be downloaded until it is restored."
											details="Every version is kept. An administrator can restore it from the project’s Recently deleted list."
											confirmLabel="Move to trash"
											pendingLabel="Moving to trash…"
											cancelLabel="Keep file"
										/>
									)}
								</div>
							</div>
						</Card>
					)}
					{!canUpload && doc.project.status === "ARCHIVED" && (
						<p className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
							This file belongs to an archived project. It can be read and downloaded; nothing can be uploaded or changed until the project is restored.
						</p>
					)}
				</div>
			</div>
		</PageShell>
	);
}
