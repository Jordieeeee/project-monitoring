"use client";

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

	function applyPaste() {
		const values = parsePastedValues(pasted);
		if (values.length === 0) {
			setPasteNotice("No numbers found in the pasted text.");
			return;
		}
		onChange(
			value.map((row, index) => ({
				...row,
				plannedPercentage: values[index] ?? row.plannedPercentage,
			})),
		);
		setPasteNotice(
			`Applied ${Math.min(values.length, value.length)} of ${value.length} ${
				value.length === 1 ? PERIOD_NOUN : PERIOD_NOUN_PLURAL
			}.`,
		);
		setPasted("");
	}

	if (locked) {
		return (
			<div className="space-y-3">
				<p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm">
					<span className="font-medium">Locked.</span> Progress reports have
					been filed against this baseline, so it is the fixed basis every
					actual is compared to. It cannot be edited or replaced. Extending the
					schedule is done with the target completion date above, which is
					recorded as a revision.
				</p>
				<BaselineChart rows={value} />
				<ul className="grid gap-x-6 gap-y-1 rounded-lg border p-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
					{value.map((row) => (
						<li key={row.period} className="flex justify-between gap-4">
							<span className="text-muted-foreground">
								{formatPeriod(row.period)}
							</span>
							<span className="font-mono tabular-nums">
								{row.plannedPercentage}%
							</span>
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

			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-sm text-muted-foreground">
					{value.length} reporting{" "}
					{value.length === 1 ? PERIOD_NOUN : PERIOD_NOUN_PLURAL}, pre-filled as
					a straight line. Edit any {PERIOD_NOUN}; press Enter to move down.
				</p>
				<Button
					type="button"
					variant="outline"
					size="sm"
					onClick={resetToStraightLine}
				>
					Reset to straight line
				</Button>
			</div>

			<div className="max-h-96 overflow-y-auto rounded-lg border">
				<table className="w-full text-sm">
					<caption className="sr-only">
						Planned cumulative accomplishment for each reporting period
					</caption>
					<thead className="sticky top-0 bg-background">
						<tr className="border-b text-left">
							<th
								scope="col"
								className="px-3 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
							>
								Period
							</th>
							<th
								scope="col"
								className="px-3 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase"
							>
								Planned cumulative %
							</th>
							<th
								scope="col"
								className="px-3 py-2 text-right text-xs font-medium tracking-wide text-muted-foreground uppercase"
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
											onKeyDown={(event) => {
												if (event.key !== "Enter") return;
												event.preventDefault();
												inputsRef.current[index + 1]?.focus();
											}}
											inputMode="decimal"
											aria-invalid={invalid || undefined}
											className="h-7 w-24 text-right font-mono tabular-nums"
										/>
									</td>
									<td className="px-3 py-1.5 text-right font-mono text-xs tabular-nums text-muted-foreground">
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

			<details className="rounded-lg border px-3 py-2 text-sm">
				<summary className="cursor-pointer rounded-sm text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
					Paste a column from a spreadsheet
				</summary>
				<div className="mt-3 space-y-2">
					<label htmlFor={pasteId} className="block text-sm">
						One value per period, in order. Extra values are ignored.
					</label>
					<Textarea
						id={pasteId}
						rows={4}
						value={pasted}
						onChange={(event) => setPasted(event.target.value)}
						placeholder={"8.5\n17\n25.5"}
						className="font-mono"
					/>
					<div className="flex items-center gap-3">
						<Button type="button" variant="outline" size="sm" onClick={applyPaste}>
							Apply values
						</Button>
						{pasteNotice && (
							<span role="status" className="text-xs text-muted-foreground">
								{pasteNotice}
							</span>
						)}
					</div>
				</div>
			</details>

			{firstDecreasing > 0 && (
				<p role="alert" className="text-sm text-destructive">
					{formatPeriod(value[firstDecreasing].period)} is lower than{" "}
					{formatPeriod(value[firstDecreasing - 1].period)}. Cumulative
					accomplishment cannot go down.
				</p>
			)}
			{firstDecreasing < 0 && !endsAtHundred && (
				<p className="text-sm text-muted-foreground">
					The final period is {last || "empty"}%, not 100%. That is allowed —
					confirm it matches the contract schedule.
				</p>
			)}
			{errors?.length ? (
				<p role="alert" className="text-sm text-destructive">
					{errors[0]}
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
