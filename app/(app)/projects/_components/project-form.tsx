"use client";

import { useActionState, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { addDays, formatIso, todayIso } from "@/lib/calendar";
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
import { DateField } from "./date-field";
import { LocationSelect } from "./location-select";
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

	/*
	  THE FLOOR ON BOTH DATE PICKERS.

	  Read on the client after mount, never during render: the server clock is
	  UTC and this app's users are at UTC+8, so a server-rendered "today" is
	  yesterday for anyone in Manila before 08:00 — and the floor would then let
	  through a date it was meant to block. `null` until mounted means the first
	  paint imposes no floor rather than a wrong one, and `DateField` also
	  relaxes the floor to whatever value the field already holds so an existing
	  project's past start date stays selectable.
	*/
	const [todayFloor, setTodayFloor] = useState<string | null>(null);
	useEffect(() => setTodayFloor(todayIso()), []);

	const floorForStart = todayFloor ?? undefined;
	// The target must clear both the floor and the chosen start date; a target
	// equal to the start is rejected by the server, so the earliest selectable
	// target is the day after.
	const floorForTarget = (() => {
		const dayAfterStart = startDate ? addDays(startDate, 1) : null;
		if (dayAfterStart && todayFloor) {
			return dayAfterStart > todayFloor ? dayAfterStart : todayFloor;
		}
		return dayAfterStart ?? todayFloor ?? undefined;
	})();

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
						hint="Barangay in Tanauan City. Type to search."
						errors={fieldErrors.location}
					>
						<LocationSelect
							id="location"
							defaultValue={defaultValues.location}
							invalid={Boolean(fieldErrors.location)}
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
				{/*
				  🔴 THE ALIGNMENT FIX. `Field` stacks label → hint → control, so
				  when one column has a hint and the other does not — which is
				  exactly this row, since the start date's hint only appears on a
				  revised project — the two controls sat on different baselines and
				  the row looked broken.

				  `grid-rows-subgrid` makes both Fields share the CardContent's row
				  track instead of each defining its own: label lines up with label,
				  control with control, however many lines the hints wrap to. This
				  is why `Field` takes `subgrid` rather than the row being patched
				  with a hand-tuned min-height, which would drift the first time
				  someone edits a hint.
				*/}
				<CardContent className="grid gap-5 sm:grid-cols-2 sm:grid-rows-[auto_auto_auto_auto]">
					<Field
						label="Start date"
						htmlFor="startDate"
						hint={
							originalNote(originalStartDate) ??
							"When work began or is scheduled to begin."
						}
						errors={fieldErrors.startDate}
						subgrid
					>
						<DateField
							id="startDate"
							name="startDate"
							value={startDate}
							onChange={(next) => {
								setStartDate(next);
								// A start date after the target makes the schedule
								// impossible; clear the target rather than leave a pair
								// that can only fail server validation.
								if (
									next &&
									targetCompletionDate &&
									targetCompletionDate <= next
								) {
									setTargetCompletionDate("");
								}
							}}
							minIso={floorForStart}
							minReason={
								floorForStart
									? "A project cannot be scheduled to start in the past."
									: undefined
							}
							invalid={Boolean(fieldErrors.startDate)}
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
						subgrid
					>
						<DateField
							id="targetCompletionDate"
							name="targetCompletionDate"
							value={targetCompletionDate}
							onChange={setTargetCompletionDate}
							minIso={floorForTarget}
							minReason={
								startDate
									? `Must be after the start date, ${formatIso(startDate)}.`
									: "A project cannot be scheduled to finish in the past."
							}
							invalid={Boolean(fieldErrors.targetCompletionDate)}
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
