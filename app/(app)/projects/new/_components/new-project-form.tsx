"use client";

import { PROJECT_DESCRIPTION_MAX } from "@/lib/constants";
import { AlertCircle, ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useTransition, type FormEvent } from "react";

import { FileDropZone } from "@/components/file-drop-zone";
import { FileIcon, mimeFromName } from "@/components/file-icon";
import { FormAlert } from "@/components/form-alert";
import { LinkButton } from "@/components/link-button";
import { useNotify } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useUploads } from "@/components/upload-tray";
import { formatFileSize } from "@/lib/attachments";
import { createProject, type CreateProjectState } from "@/lib/server/projects/actions";
import { fileProblem, MAX_FILES_PER_BATCH, projectTitleKey } from "@/lib/upload-queue";

type Existing = { id: string; name: string; status: string };
type Picked = { key: string; file: File; preview?: string };

const DESCRIPTION_MAX = PROJECT_DESCRIPTION_MAX;

export function NewProjectForm({ existing }: { existing: Existing[] }) {
	const id = useId();
	const router = useRouter();
	const notify = useNotify();
	const uploads = useUploads();
	const formRef = useRef<HTMLFormElement>(null);
	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	const [files, setFiles] = useState<Picked[]>([]);
	const [refused, setRefused] = useState<string[]>([]);
	const [state, setState] = useState<CreateProjectState>({ ok: false });
	const [pending, startTransition] = useTransition();

	// Said while typing, before anything is saved: this title is already a project.
	const duplicate = useMemo(() => {
		const key = projectTitleKey(name);
		return key ? existing.find((project) => projectTitleKey(project.name) === key) ?? null : null;
	}, [name, existing]);

	// Image previews are object URLs: released when a file is removed, and all at once on unmount.
	const previews = useRef(new Set<string>());
	useEffect(() => {
		const urls = previews.current;
		return () => urls.forEach((url) => URL.revokeObjectURL(url));
	}, []);
	function remove(item: Picked) {
		if (item.preview) { URL.revokeObjectURL(item.preview); previews.current.delete(item.preview); }
		setFiles((current) => current.filter((other) => other.key !== item.key));
	}

	// Computed outside a state updater: an updater may run twice in development,
	// which would create two object URLs per image and report every refusal twice.
	function add(incoming: File[]) {
		const problems: string[] = [];
		const seen = new Set(files.map((item) => item.key));
		const next = [...files];
		for (const file of incoming) {
			const key = `${file.name}:${file.size}:${file.lastModified}`;
			if (seen.has(key)) continue;
			const problem = fileProblem(file);
			if (problem) { problems.push(`${file.name}: ${problem}.`); continue; }
			if (next.length >= MAX_FILES_PER_BATCH) { problems.push(`${file.name}: at most ${MAX_FILES_PER_BATCH} files at once; add the rest from the project afterwards.`); continue; }
			seen.add(key);
			const preview = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
			if (preview) previews.current.add(preview);
			next.push({ key, file, preview });
		}
		setFiles(next);
		setRefused(problems);
	}

	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (pending) return;
		const data = new FormData();
		data.set("name", name);
		data.set("description", description);
		startTransition(async () => {
			let result: CreateProjectState;
			try {
				result = await createProject(state, data);
			} catch {
				result = { ok: false, formError: "Could not reach the server. Check the office network connection and try again." };
			}
			setState(result);
			if (!result.ok || !result.project) return;
			const project = result.project;
			if (files.length) uploads.upload(files.map((item) => item.file), { projectId: project.id, projectName: project.name });
			formRef.current?.dispatchEvent(new Event("twd:form-saved", { bubbles: true }));
			notify({
				title: "Project created",
				description: files.length ? `${project.name} — uploading ${files.length} ${files.length === 1 ? "file" : "files"}. You can keep working.` : project.name,
			});
			router.push(`/projects?project=${encodeURIComponent(project.id)}`);
		});
	}

	const errors = state.fieldErrors ?? {};
	const nameError = errors.name?.[0] ?? null;
	const total = files.reduce((sum, item) => sum + item.file.size, 0);

	return (
		<form ref={formRef} onSubmit={submit} noValidate data-track-changes className="space-y-6">
			{state.formError && <FormAlert>{state.formError}</FormAlert>}

			<section className="space-y-5 rounded-xl border bg-card p-5 sm:p-6">
				<div className="space-y-2">
					<label htmlFor={`${id}-name`} className="block text-sm font-medium">
						Project title <span aria-hidden="true" className="text-destructive">*</span>
					</label>
					<Input
						id={`${id}-name`}
						name="name"
						required
						autoFocus
						maxLength={200}
						autoComplete="off"
						value={name}
						onChange={(event) => { setName(event.target.value); if (state.fieldErrors?.name) setState({ ok: false }); }}
						placeholder="e.g. Pipe replacement, Brgy. Darasa to Brgy. Sambat"
						aria-invalid={nameError || duplicate ? true : undefined}
						aria-describedby={`${id}-name-note`}
						className="h-11 text-base"
					/>
					<div id={`${id}-name-note`} aria-live="polite" className="text-xs leading-relaxed">
						{duplicate ? (
							<p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-destructive">
								<AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
								A project with this title already exists{duplicate.status === "ARCHIVED" ? " (archived)" : duplicate.status === "COMPLETED" ? " (completed)" : ""}.
								<Link href={`/projects?project=${encodeURIComponent(duplicate.id)}`} className="font-medium text-primary underline underline-offset-4">Open it</Link>
							</p>
						) : nameError ? (
							<p role="alert" className="flex items-center gap-1.5 text-destructive"><AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />{nameError}</p>
						) : (
							<p className="text-muted-foreground">Use the name people will search for. It must be different from every other project.</p>
						)}
					</div>
				</div>

				<div className="space-y-2">
					<div className="flex items-baseline justify-between gap-3">
						<label htmlFor={`${id}-description`} className="text-sm font-medium">
							Description <span className="font-normal text-muted-foreground">(recommended)</span>
						</label>
						<span className="num text-xs text-muted-foreground" aria-hidden="true">{description.length.toLocaleString("en-US")}/{DESCRIPTION_MAX.toLocaleString("en-US")}</span>
					</div>
					<Textarea
						id={`${id}-description`}
						name="description"
						rows={4}
						maxLength={DESCRIPTION_MAX}
						value={description}
						onChange={(event) => setDescription(event.target.value)}
						placeholder="What the project is, where, and who it is with — a sentence or two helps others find it."
						aria-invalid={errors.description ? true : undefined}
					/>
					{errors.description && <p role="alert" className="text-xs text-destructive">{errors.description[0]}</p>}
				</div>
			</section>

			<section aria-labelledby={`${id}-files`} className="space-y-4 rounded-xl border bg-card p-5 sm:p-6">
				<div className="flex items-baseline justify-between gap-3">
					<h2 id={`${id}-files`} className="text-sm font-medium">Files <span className="font-normal text-muted-foreground">(optional)</span></h2>
					{files.length > 0 && <p className="text-xs text-muted-foreground">{files.length} {files.length === 1 ? "file" : "files"} · {formatFileSize(total)}</p>}
				</div>
				<FileDropZone onFiles={add} disabled={pending} compact={files.length > 0} />
				{refused.length > 0 && <FormAlert>{`Not added: ${refused.join(" ")}`}</FormAlert>}
				{files.length > 0 && (
					<ul aria-label="Files to upload" className="divide-y rounded-lg border">
						{files.map((item) => (
							<li key={item.key} className="flex items-center gap-3 p-3">
								{item.preview ? (
									// eslint-disable-next-line @next/next/no-img-element -- a local object URL, not an optimisable asset
									<img src={item.preview} alt="" className="size-10 shrink-0 rounded-lg border object-cover" />
								) : (
									<FileIcon mimeType={item.file.type || mimeFromName(item.file.name)} />
								)}
								<div className="min-w-0 flex-1">
									<p className="truncate text-sm font-medium" title={item.file.name}>{item.file.name}</p>
									<p className="text-xs text-muted-foreground">{formatFileSize(item.file.size)}</p>
								</div>
								<Button type="button" variant="ghost" size="icon" disabled={pending} aria-label={`Remove ${item.file.name}`} onClick={() => remove(item)}>
									<X aria-hidden="true" />
								</Button>
							</li>
						))}
					</ul>
				)}
				<p className="text-xs text-muted-foreground text-pretty">Every file is checked for malware before it is saved. Uploads continue in the corner of the screen after the project is created.</p>
			</section>

			<div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
				<LinkButton href="/projects" variant="outline" size="lg">Cancel</LinkButton>
				<Button type="submit" size="lg" disabled={pending || !name.trim() || Boolean(duplicate)} aria-busy={pending} className="press">
					{pending ? "Creating…" : files.length ? `Create project and upload ${files.length} ${files.length === 1 ? "file" : "files"}` : "Create project"}
					{!pending && <ArrowRight aria-hidden="true" />}
				</Button>
			</div>
		</form>
	);
}
