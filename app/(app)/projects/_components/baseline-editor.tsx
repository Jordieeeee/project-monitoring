"use client";

import { AlertCircle } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
	PERIOD_NOUN,
	PERIOD_NOUN_PLURAL,
	formatPeriod,
	generatePeriods,
} from "@/lib/periods";
import type { BaselineRow } from "@/lib/types/projects";

import { BaselineChart } from "./baseline-chart";

/**
 * Straight-line cumulative curve: period i of n is worth i/n of the work.
 * Integer centi-percent arithmetic, formatted back to a decimal string.
 */
function straightLine(count: number): string[] {
	return Array.from({ length: count }, (_, index) => {
		const centi = Math.round((10000 * (index + 1)) / count);
		return `${Math.floor(centi / 100)}.${`${centi % 100}`.padStart(2, "0")}`;
	});
}

function sanitisePercentage(raw: string): string {
	const cleaned = raw.replace(/[^\d.]/g, "");
	const [whole = "", ...rest] = cleaned.split(".");
	const fraction = rest.join("").slice(0, 2);
	const head = whole.slice(0, 3);
	return cleaned.includes(".") ? `${head}.${fraction}` : head;
}

/** null when unparseable, otherwise integer centi-percent (0–10000). */
function toCentiPercent(raw: string): number | null {
	if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw)) return null;
	const [whole, fraction = ""] = raw.split(".");
	return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function formatDelta(current: string, previous: string | null): string {
	const now = toCentiPercent(current);
	const before = previous === null ? 0 : toCentiPercent(previous);
	if (now === null || before === null) return "—";
	const delta = now - before;
	const sign = delta < 0 ? "−" : "+";
	const absolute = Math.abs(delta);
	return `${sign}${Math.floor(absolute / 100)}.${`${absolute % 100}`.padStart(2, "0")}`;
}

/** Pull an ordered list of numbers out of a pasted spreadsheet column. */
function parsePastedValues(raw: string): string[] {
	return raw
		.split(/[\s,;]+/)
		.map((token) => token.replace(/[%₱]/g, "").trim())
		.filter((token) => token !== "")
		.map(sanitisePercentage)
		.filter((token) => token !== "");
}

/**
 * The planned accomplishment curve.
 *
 * Design: the schedule is derivable from the two dates the admin already
 * entered, so the editor generates the rows and a straight-line curve, draws
 * the resulting curve above the table so they can see what they are
 * committing to, and offers three ways out of typing — straight-line reset,
 * fill-down from any row, and pasting a column straight from a spreadsheet —
 * while Enter walks down the column instead of submitting the form.
 */
export function BaselineEditor({
	startDate,
	targetCompletionDate,
	value,
	onChange,
	errors,
	locked,
}: {
	startDate: string;
	targetCompletionDate: string;
	value: BaselineRow[];
	onChange: (rows: BaselineRow[]) => void;
	errors?: string[];
	locked?: boolean;
}) {
	const periods = useMemo(
		() => generatePeriods(startDate, targetCompletionDate),
		[startDate, targetCompletionDate],
	);
	const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
	const [pasted, setPasted] = useState("");
	const [pasteNotice, setPasteNotice] = useState<string | null>(null);
	const pasteId = useId();

	// Keep the rows in step with the dates: surviving periods keep their value,
	// newly covered periods get the straight-line default.
	const signature = periods.join(",");
	useEffect(() => {
		if (locked) return;
		const existing = new Map(
			value.map((row) => [row.period, row.plannedPercentage]),
		);
		const defaults = straightLine(periods.length);
		const next = periods.map((period, index) => ({
			period,
			plannedPercentage: existing.get(period) ?? defaults[index],
		}));

		const unchanged =
			next.length === value.length &&
			next.every(
				(row, index) =>
					row.period === value[index]?.period &&
					row.plannedPercentage === value[index]?.plannedPercentage,
			);
		if (!unchanged) onChange(next);
		// `value`/`onChange` intentionally excluded: this reconciles on date change.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [signature, locked]);

	function setRow(index: number, plannedPercentage: string) {
		onChange(
			value.map((row, rowIndex) =>
				rowIndex === index ? { ...row, plannedPercentage } : row,
			),
		);
	}

	function fillToEnd(index: number) {
		const target = value[index]?.plannedPercentage ?? "";
		onChange(
			value.map((row, rowIndex) =>
				rowIndex > index ? { ...row, plannedPercentage: target } : row,
			),
		);
	}

	function resetToStraightLine() {
		const defaults = straightLine(value.length);
		onChange(
			value.map((row, index) => ({
				...row,
				plannedPercentage: defaults[index],
			})),
		);
	}

	/**
	 * Write a parsed column into the grid starting at `from`. Shared by the
	 * paste-into-a-cell gesture and the explicit paste box below the table, so
	 * both land the values the same way.
	 */
	function applyValuesFrom(from: number, values: string[]): number {
		const applied = Math.min(values.length, value.length - from);
		onChange(
			value.map((row, index) =>
				index >= from && values[index - from] !== undefined
					? { ...row, plannedPercentage: values[index - from] }
					: row,
			),
		);
		return applied;
	}

	function noticeFor(applied: number, from: number): string {
		return `Applied ${applied} ${applied === 1 ? PERIOD_NOUN : PERIOD_NOUN_PLURAL}, starting at ${formatPeriod(value[from].period)}.`;
	}

	function applyPaste() {
		const values = parsePastedValues(pasted);
		if (values.length === 0) {
			setPasteNotice("No numbers found in the pasted text.");
			return;
		}
		setPasteNotice(noticeFor(applyValuesFrom(0, values), 0));
		setPasted("");
	}

	/**
	 * Pasting a column straight into a cell.
	 *
	 * The admin doing this has the schedule open in a spreadsheet. The gesture
	 * they will try first is: copy the column, click the period it starts at,
	 * Ctrl+V. Making that work is the difference between this screen taking one
	 * minute and taking twenty. A single-value paste is left to the browser, so
	 * correcting one cell still behaves normally.
	 */
	function handleCellPaste(
		index: number,
		event: React.ClipboardEvent<HTMLInputElement>,
	) {
		const values = parsePastedValues(event.clipboardData.getData("text"));
		if (values.length < 2) return;
		event.preventDefault();
		setPasteNotice(noticeFor(applyValuesFrom(index, values), index));
	}

	if (locked) {
		return (
			<div className="space-y-4">
				<p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm leading-relaxed text-pretty">
					<span className="font-semibold">Locked.</span> Progress reports have
					been filed against this baseline, so it is the fixed basis every
					actual is compared to. It cannot be edited or replaced. Extending the
					schedule is done with the target completion date above, which is
					recorded as a revision.
				</p>
				<BaselineChart rows={value} />
				<ul className="grid gap-x-8 gap-y-1.5 rounded-lg border p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
					{value.map((row) => (
						<li key={row.period} className="flex justify-between gap-4">
							<span className="text-muted-foreground">
								{formatPeriod(row.period)}
							</span>
							<span className="num">{row.plannedPercentage}%</span>
						</li>
					))}
				</ul>
			</div>
		);
	}

	if (periods.length === 0) {
		return (
			<div className="rounded-lg border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">
				Enter a start date and a target completion date. The reporting schedule
				is generated from them.
			</div>
		);
	}

	const firstDecreasing = value.findIndex((row, index) => {
		if (index === 0) return false;
		const now = toCentiPercent(row.plannedPercentage);
		const before = toCentiPercent(value[index - 1].plannedPercentage);
		return now !== null && before !== null && now < before;
	});
	const last = value.at(-1)?.plannedPercentage;
	const endsAtHundred = last !== undefined && toCentiPercent(last) === 10000;

	return (
		<div className="space-y-4">
			<BaselineChart rows={value} />

			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="max-w-lg space-y-1">
					<p className="text-sm leading-normal text-muted-foreground text-pretty">
						{value.length} reporting{" "}
						{value.length === 1 ? PERIOD_NOUN : PERIOD_NOUN_PLURAL}, pre-filled
						as a straight line.
					</p>
					<p className="text-xs leading-normal text-muted-foreground text-pretty">
						Enter or ↓ moves to the next {PERIOD_NOUN}, ↑ moves back. Paste a
						column from a spreadsheet into any cell to fill from there down.
					</p>
				</div>
				<Button
					type="button"
					variant="outline"
					size="sm"
					onClick={resetToStraightLine}
				>
					Reset to straight line
				</Button>
			</div>

			{/*
			  One live region for the whole editor, so a paste — by either route —
			  is announced once rather than twice or not at all.
			*/}
			<p role="status" aria-live="polite" className="sr-only">
				{pasteNotice ?? ""}
			</p>

			{/*
			  🔴 THE HONEST NOTE. This grid is the heaviest data entry in the
			  product — twenty-four periods, entered in one sitting, a few times a
			  year, by an administrator who is at a desk. It is made to WORK on a
			  phone below (the row becomes a stacked block, the input goes
			  full-width and 48px tall, fill-down stays reachable), but a phone
			  cannot show the shape of the curve you are committing to and the
			  number you are typing at the same time, and the paste-a-column path
			  — the thing that turns twenty minutes into one — has no equivalent
			  on a phone keyboard. Saying so is more useful than pretending.
			*/}
			<p className="rounded-lg border border-dashed bg-muted/30 px-4 py-3 text-sm leading-relaxed text-pretty md:hidden">
				<span className="font-medium">Better on a larger screen.</span> You can
				enter the baseline here, one period at a time. On a tablet or desktop
				you also get the curve beside the figures and can paste a whole column
				from a spreadsheet at once.
			</p>

			{/* Stacked, one period per block. Below `md` only. */}
			<ul className="space-y-3 md:hidden">
				{value.map((row, index) => {
					const invalid =
						toCentiPercent(row.plannedPercentage) === null ||
						index === firstDecreasing;
					return (
						<li key={row.period} className="rounded-lg border p-3.5">
							<div className="flex items-baseline justify-between gap-3">
								<span className="text-sm font-medium">
									{formatPeriod(row.period)}
								</span>
								<span className="num text-xs text-muted-foreground">
									{formatDelta(
										row.plannedPercentage,
										index === 0 ? null : value[index - 1].plannedPercentage,
									)}{" "}
									on the period before
								</span>
							</div>
							<div className="mt-2.5 flex items-center gap-2">
								<Input
									aria-label={`Planned cumulative percentage for ${formatPeriod(row.period)}`}
									value={row.plannedPercentage}
									onChange={(event) =>
										setRow(index, sanitisePercentage(event.target.value))
									}
									onFocus={(event) => event.currentTarget.select()}
									onPaste={(event) => handleCellPaste(index, event)}
									inputMode="decimal"
									aria-invalid={invalid || undefined}
									className="num h-12 flex-1 text-right text-base"
								/>
								<span className="num text-sm text-muted-foreground">%</span>
								{index < value.length - 1 && (
									<Button
										type="button"
										variant="outline"
										onClick={() => fillToEnd(index)}
										className="h-12 shrink-0"
									>
										Fill down
										<span className="sr-only">
											{" "}
											from {formatPeriod(row.period)} to every later period
										</span>
									</Button>
								)}
							</div>
						</li>
					);
				})}
			</ul>

			<div className="hidden max-h-96 overflow-y-auto rounded-lg border md:block">
				<table className="w-full text-sm">
					<caption className="sr-only">
						Planned cumulative accomplishment for each reporting period
					</caption>
					<thead className="sticky top-0 bg-background">
						<tr className="border-b text-left">
							<th
								scope="col"
								className="eyebrow px-3 py-2"
							>
								Period
							</th>
							<th
								scope="col"
								className="eyebrow px-3 py-2"
							>
								Planned cumulative %
							</th>
							<th
								scope="col"
								className="eyebrow px-3 py-2 text-right"
							>
								Change
							</th>
							<th scope="col" className="px-3 py-2">
								<span className="sr-only">Row actions</span>
							</th>
						</tr>
					</thead>
					<tbody>
						{value.map((row, index) => {
							const invalid =
								toCentiPercent(row.plannedPercentage) === null ||
								index === firstDecreasing;
							return (
								<tr key={row.period} className="border-t">
									<th
										scope="row"
										className="px-3 py-1.5 text-left font-normal whitespace-nowrap"
									>
										{formatPeriod(row.period)}
									</th>
									<td className="px-3 py-1.5">
										<Input
											ref={(element) => {
												inputsRef.current[index] = element;
											}}
											aria-label={`Planned cumulative percentage for ${formatPeriod(row.period)}`}
											value={row.plannedPercentage}
											onChange={(event) =>
												setRow(index, sanitisePercentage(event.target.value))
											}
											/*
											  A 24-row baseline is entered top to bottom in one
											  sitting, so this column behaves like a spreadsheet
											  column: Enter and Down move to the next period, Up
											  moves back, and Enter never submits the form. Focus
											  selects the existing value so typing replaces it
											  rather than appending to it — the single biggest
											  source of "why is it 8.508.50" in a pre-filled grid.
											*/
											onFocus={(event) => event.currentTarget.select()}
											onPaste={(event) => handleCellPaste(index, event)}
											onKeyDown={(event) => {
												const step =
													event.key === "Enter" || event.key === "ArrowDown"
														? 1
														: event.key === "ArrowUp"
															? -1
															: 0;
												if (step === 0) return;
												event.preventDefault();
												inputsRef.current[index + step]?.focus();
											}}
											inputMode="decimal"
											aria-invalid={invalid || undefined}
											className="num h-8 w-24 text-right"
										/>
									</td>
									<td className="num px-3 py-1.5 text-right text-xs text-muted-foreground">
										{formatDelta(
											row.plannedPercentage,
											index === 0 ? null : value[index - 1].plannedPercentage,
										)}
									</td>
									<td className="px-3 py-1.5 text-right">
										{index < value.length - 1 && (
											<Button
												type="button"
												variant="ghost"
												size="xs"
												onClick={() => fillToEnd(index)}
											>
												Fill down
												<span className="sr-only">
													{" "}
													from {formatPeriod(row.period)} to every later period
												</span>
											</Button>
										)}
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>

			<details className="rounded-lg border px-3.5 py-2.5 text-sm">
				<summary className="cursor-pointer rounded-sm text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
					Paste the whole column at once
				</summary>
				<div className="mt-3 space-y-2.5">
					<label
						htmlFor={pasteId}
						className="block text-sm leading-normal text-pretty"
					>
						One value per {PERIOD_NOUN}, in order, starting at the first{" "}
						{PERIOD_NOUN}. Extra values are ignored. Pasting into a cell in the
						table above does the same thing from that row down.
					</label>
					<Textarea
						id={pasteId}
						rows={4}
						value={pasted}
						onChange={(event) => setPasted(event.target.value)}
						placeholder={"8.5\n17\n25.5"}
						className="num"
					/>
					<div className="flex items-center gap-3">
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={applyPaste}
						>
							Apply values
						</Button>
						{pasteNotice && (
							<span className="text-xs text-muted-foreground">
								{pasteNotice}
							</span>
						)}
					</div>
				</div>
			</details>

			{firstDecreasing > 0 && (
				<p
					role="alert"
					className="flex items-start gap-1.5 text-sm text-destructive text-pretty"
				>
					<AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
					<span>
						{formatPeriod(value[firstDecreasing].period)} is lower than{" "}
						{formatPeriod(value[firstDecreasing - 1].period)}. Cumulative
						accomplishment cannot go down — each {PERIOD_NOUN} is the total
						achieved by its end, not the work done within it.
					</span>
				</p>
			)}
			{firstDecreasing < 0 && !endsAtHundred && (
				<p className="text-sm leading-normal text-muted-foreground text-pretty">
					The final {PERIOD_NOUN} is{" "}
					<span className="num">{last || "empty"}%</span>, not 100%. That is
					allowed — confirm it matches the contract schedule.
				</p>
			)}
			{errors?.length ? (
				<p
					role="alert"
					className="flex items-start gap-1.5 text-sm text-destructive text-pretty"
				>
					<AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
					<span>{errors[0]}</span>
				</p>
			) : null}

			<input
				type="hidden"
				name="baseline"
				value={JSON.stringify(value)}
				readOnly
			/>
		</div>
	);
}
