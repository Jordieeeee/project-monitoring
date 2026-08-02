"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDate, toUtcDate } from "@/lib/periods";
import {
	EMPTY_ACTION_STATE,
	type ActionState,
	type BaselineRow,
	type ProjectFormValues,
} from "@/lib/types/projects";

import { LinkButton } from "../../_components/link-button";
import { Field } from "@/components/field";

import { BaselineEditor } from "./baseline-editor";
import { MoneyInput } from "./money-input";

function originalNote(isoDate: string | null | undefined): string | null {
	if (!isoDate) return null;
	const parsed = toUtcDate(isoDate);
	return parsed ? `Originally ${formatDate(parsed)}.` : null;
}

export function ProjectForm({
	action,
	defaultValues,
	submitLabel,
	cancelHref,
	baselineLocked = false,
	originalStartDate,
	originalTargetCompletionDate,
}: {
	action: (state: ActionState, formData: FormData) => Promise<ActionState>;
	defaultValues: ProjectFormValues;
	submitLabel: string;
	cancelHref: string;
	/** True when progress reports exist: the comparison basis is frozen. */
	baselineLocked?: boolean;
	originalStartDate?: string | null;
	originalTargetCompletionDate?: string | null;
}) {
	const [state, formAction, pending] = useActionState(
		action,
		EMPTY_ACTION_STATE,
	);
	const [startDate, setStartDate] = useState(defaultValues.startDate);
	const [targetCompletionDate, setTargetCompletionDate] = useState(
		defaultValues.targetCompletionDate,
	);
	const [baseline, setBaseline] = useState<BaselineRow[]>(
		defaultValues.baseline,
	);

	const fieldErrors = state.fieldErrors ?? {};

	return (
		<form action={formAction} className="space-y-6">
			{state.formError && (
				<div
					role="alert"
					className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
				>
					{state.formError}
				</div>
			)}

			<Card>
				<CardHeader>
					<CardTitle>Project details</CardTitle>
					<CardDescription>
						How the project is identified in every report and export.
					</CardDescription>
				</CardHeader>
				<CardContent className="grid gap-5 sm:grid-cols-2">
					<Field
						label="Project name"
						htmlFor="name"
						errors={fieldErrors.name}
						className="sm:col-span-2"
					>
						<Input
							id="name"
							name="name"
							defaultValue={defaultValues.name}
							placeholder="Replacement of 300mm transmission line"
							aria-invalid={Boolean(fieldErrors.name) || undefined}
							autoComplete="off"
						/>
					</Field>

					<Field
						label="Location"
						htmlFor="location"
						hint="Barangay or service area."
						errors={fieldErrors.location}
					>
						<Input
							id="location"
							name="location"
							defaultValue={defaultValues.location}
							placeholder="Brgy. Darasa, Tanauan City"
							aria-invalid={Boolean(fieldErrors.location) || undefined}
							autoComplete="off"
						/>
					</Field>

					<Field
						label="Contractor"
						htmlFor="contractor"
						hint="Organisation executing the work."
						errors={fieldErrors.contractor}
					>
						<Input
							id="contractor"
							name="contractor"
							defaultValue={defaultValues.contractor}
							placeholder="South Luzon Water"
							aria-invalid={Boolean(fieldErrors.contractor) || undefined}
							autoComplete="off"
						/>
					</Field>

					<Field
						label="Contract budget"
						htmlFor="budget"
						hint="Philippine pesos (₱). Thousands are separated as you type."
						errors={fieldErrors.budget}
					>
						<MoneyInput
							id="budget"
							name="budget"
							defaultValue={defaultValues.budget}
							invalid={Boolean(fieldErrors.budget)}
						/>
					</Field>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Schedule</CardTitle>
					<CardDescription>
						{baselineLocked
							? "These dates can be revised. The original is kept and shown on the project, so progress can be read against both."
							: "These dates generate the reporting periods below."}
					</CardDescription>
				</CardHeader>
				<CardContent className="grid gap-5 sm:grid-cols-2">
					<Field
						label="Start date"
						htmlFor="startDate"
						hint={originalNote(originalStartDate) ?? undefined}
						errors={fieldErrors.startDate}
					>
						<Input
							id="startDate"
							name="startDate"
							type="date"
							value={startDate}
							onChange={(event) => setStartDate(event.target.value)}
							aria-invalid={Boolean(fieldErrors.startDate) || undefined}
						/>
					</Field>

					<Field
						label="Target completion date"
						htmlFor="targetCompletionDate"
						hint={
							originalNote(originalTargetCompletionDate) ??
							"Must be after the start date."
						}
						errors={fieldErrors.targetCompletionDate}
					>
						<Input
							id="targetCompletionDate"
							name="targetCompletionDate"
							type="date"
							min={startDate || undefined}
							value={targetCompletionDate}
							onChange={(event) =>
								setTargetCompletionDate(event.target.value)
							}
							aria-invalid={
								Boolean(fieldErrors.targetCompletionDate) || undefined
							}
						/>
					</Field>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Planned baseline</CardTitle>
					<CardDescription>
						Cumulative planned accomplishment per reporting period. Every
						progress report is compared against these figures.
					</CardDescription>
				</CardHeader>
				<CardContent>
					<BaselineEditor
						startDate={startDate}
						targetCompletionDate={targetCompletionDate}
						value={baseline}
						onChange={setBaseline}
						errors={fieldErrors.baseline}
						locked={baselineLocked}
					/>
				</CardContent>
			</Card>

			<div className="flex items-center justify-end gap-2">
				<LinkButton href={cancelHref} variant="ghost">
					Cancel
				</LinkButton>
				<Button type="submit" disabled={pending}>
					{pending ? "Saving…" : submitLabel}
				</Button>
			</div>
		</form>
	);
}
