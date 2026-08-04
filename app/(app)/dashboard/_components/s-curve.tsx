import {
	curveSegments,
	METRIC_SCALE,
	type CurvePoint,
} from "@/lib/monitoring";
import { formatDate, periodOf } from "@/lib/periods";
import { PRIMARY_METRIC } from "@/lib/report-fields";

/**
 * Planned versus approved-actual cumulative accomplishment over time.
 *
 * Hand-built SVG, rendered on the server. There is no charting library in this
 * project and this module does not add one: the values arrive as exact integers
 * scaled by `METRIC_SCALE` and are used here only to compute pixel coordinates,
 * so the float that geometry needs can never reach a displayed figure. Every
 * number on screen is a string produced by `lib/monitoring.ts`.
 *
 * A period with no approved report is a GAP: the actual line stops and starts
 * again. Nothing is interpolated across it, because a figure nobody reported
 * and the General Manager never approved does not exist.
 *
 * ACCESSIBILITY. This chart is decorative in the strict sense — it carries no
 * value that is not also in the period table directly beneath it. That table is
 * the text alternative: it lists planned, actual, variance and status for every
 * period plotted here, is keyboard-navigable, and is announced by its caption.
 * The chart itself is a single `role="img"` with a summary label, so a screen
 * reader is never walked through hundreds of meaningless path nodes.
 */

const WIDTH = 760;
const HEIGHT = 290;
const PAD_LEFT = 48;
const PAD_RIGHT = 20;
const PAD_TOP = 26;
const PAD_BOTTOM = 46;
const PLOT_WIDTH = WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = HEIGHT - PAD_TOP - PAD_BOTTOM;

/** 0, 25, 50, 75, 100 — enough to read the shape, few enough to stay quiet. */
const Y_TICKS = [0, 25, 50, 75, 100];

/** Roughly this many period labels on the axis before they are thinned out. */
const MAX_X_LABELS = 12;

const FULL = 100 * METRIC_SCALE;

function xFor(index: number, count: number): number {
	if (count <= 1) return PAD_LEFT + PLOT_WIDTH / 2;
	return PAD_LEFT + (index / (count - 1)) * PLOT_WIDTH;
}

function yFor(scaled: number): number {
	const clamped = Math.min(Math.max(scaled, 0), FULL);
	return PAD_TOP + PLOT_HEIGHT - (clamped / FULL) * PLOT_HEIGHT;
}

function pointsAttr(
	segment: { index: number; value: number }[],
	count: number,
): string {
	return segment
		.map((point) => `${xFor(point.index, count)},${yFor(point.value)}`)
		.join(" ");
}

/** One sentence describing the whole chart, for the `role="img"` label. */
function summaryLabel(points: readonly CurvePoint[]): string {
	const approved = points.filter((point) => point.actual !== null);
	const overdue = points.filter((point) => point.state === "OVERDUE");
	const first = approved[0];
	const last = approved.at(-1);

	if (!first || !last) {
		return `Planned cumulative accomplishment across ${points.length} periods. No approved actual figures yet, so no actual curve is drawn.`;
	}

	const gaps = approved.length < points.filter((p) => p.hasEnded).length;
	return [
		`Planned versus actual cumulative accomplishment across ${points.length} periods.`,
		`Approved actual runs from ${first.actual}${PRIMARY_METRIC.unit ?? ""} in ${first.label} to ${last.actual}${PRIMARY_METRIC.unit ?? ""} in ${last.label}.`,
		last.variance ? `At ${last.label} the project is ${last.variance.text.toLowerCase()}.` : "",
		gaps ? "Periods without an approved report are left blank rather than joined up." : "",
		overdue.length > 0
			? `${overdue.length} ended ${overdue.length === 1 ? "period has" : "periods have"} no submission at all.`
			: "",
		"The same figures are listed in the period table below this chart.",
	]
		.filter(Boolean)
		.join(" ");
}

/** Dash pattern shown in the legend, so the two series differ without colour. */
function LegendSwatch({ dashed }: { dashed: boolean }) {
	return (
		<svg
			viewBox="0 0 28 8"
			className="h-2 w-7 shrink-0"
			aria-hidden="true"
			focusable="false"
		>
			<line
				x1="0"
				y1="4"
				x2="28"
				y2="4"
				className={dashed ? "stroke-muted-foreground" : "stroke-foreground"}
				strokeWidth={dashed ? 2 : 2.5}
				strokeDasharray={dashed ? "6 4" : undefined}
				strokeLinecap="round"
			/>
			{!dashed && <rect x="12" y="1" width="6" height="6" className="fill-foreground" />}
		</svg>
	);
}

export function SCurve({
	points,
	targetCompletionDate,
	originalTargetCompletionDate,
}: {
	points: CurvePoint[];
	targetCompletionDate: Date;
	originalTargetCompletionDate: Date | null;
}) {
	const count = points.length;
	const plannedSegments = curveSegments(points, "planned");
	const actualSegments = curveSegments(points, "actual");
	const lastActual = points.filter((point) => point.actual !== null).at(-1);
	const lastPlanned = points.filter((point) => point.planned !== null).at(-1);

	const labelStep = Math.max(1, Math.ceil(count / MAX_X_LABELS));

	/**
	 * Deadlines as vertical rules, not as extra curves. The planned baseline is
	 * locked to the schedule it was drawn against (CLAUDE.md §4), so a revised
	 * completion date moves the finish line, not the curve — two thin markers
	 * say that without turning the chart into spaghetti.
	 */
	const deadlines = [
		originalTargetCompletionDate
			? {
					key: "original",
					label: "Original target",
					date: originalTargetCompletionDate,
					period: periodOf(originalTargetCompletionDate),
				}
			: null,
		{
			key: "target",
			label: originalTargetCompletionDate ? "Revised target" : "Target completion",
			date: targetCompletionDate,
			period: periodOf(targetCompletionDate),
		},
	]
		.filter((deadline) => deadline !== null)
		.map((deadline) => ({
			...deadline,
			index: points.findIndex((point) => point.period === deadline.period),
		}))
		.filter((deadline) => deadline.index >= 0);

	return (
		<figure className="space-y-3">
			<figcaption className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
				<span className="flex items-center gap-2">
					<LegendSwatch dashed />
					<span className="text-muted-foreground">
						Planned baseline
						{lastPlanned && (
							<span className="ml-1 font-mono tabular-nums">
								(ends {lastPlanned.planned}
								{PRIMARY_METRIC.unit})
							</span>
						)}
					</span>
				</span>
				<span className="flex items-center gap-2">
					<LegendSwatch dashed={false} />
					<span className="font-medium">
						Approved actual
						{lastActual && (
							<span className="ml-1 font-mono tabular-nums">
								({lastActual.actual}
								{PRIMARY_METRIC.unit} at {lastActual.label})
							</span>
						)}
					</span>
				</span>
				<span className="flex items-center gap-2 text-muted-foreground">
					<span
						aria-hidden="true"
						className="h-3 w-3 rounded-xs bg-status-overdue ring-1 ring-inset ring-status-overdue-foreground/30"
					/>
					Overdue period — nothing submitted
				</span>
			</figcaption>

			<svg
				viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
				className="w-full rounded-xl border bg-card"
				role="img"
				aria-label={summaryLabel(points)}
			>
				{/* Overdue periods, banded behind everything: silence made visible. */}
				{points.map((point, index) =>
					point.state === "OVERDUE" ? (
						<rect
							key={`overdue-${point.period}`}
							x={xFor(index, count) - Math.min(14, PLOT_WIDTH / Math.max(count, 1) / 2)}
							y={PAD_TOP}
							width={Math.min(28, PLOT_WIDTH / Math.max(count, 1))}
							height={PLOT_HEIGHT}
							className="fill-status-overdue"
						/>
					) : null,
				)}

				{/* Y axis: horizontal rules and their labels. */}
				{Y_TICKS.map((tick) => {
					const y = yFor(tick * METRIC_SCALE);
					return (
						<g key={`y-${tick}`}>
							<line
								x1={PAD_LEFT}
								y1={y}
								x2={WIDTH - PAD_RIGHT}
								y2={y}
								className={tick === 0 ? "stroke-border" : "stroke-border/60"}
								strokeWidth="1"
							/>
							<text
								x={PAD_LEFT - 8}
								y={y + 4}
								textAnchor="end"
								className="fill-muted-foreground font-mono text-[11px]"
							>
								{tick}
								{PRIMARY_METRIC.unit}
							</text>
						</g>
					);
				})}

				{/* Deadlines. */}
				{deadlines.map((deadline) => {
					const x = xFor(deadline.index, count);
					const anchor = x > WIDTH - 120 ? "end" : "start";
					return (
						<g key={deadline.key}>
							<line
								x1={x}
								y1={PAD_TOP - 8}
								x2={x}
								y2={PAD_TOP + PLOT_HEIGHT}
								className="stroke-foreground/40"
								strokeWidth="1"
								strokeDasharray="2 3"
							/>
							<text
								x={anchor === "end" ? x - 4 : x + 4}
								y={PAD_TOP - 12}
								textAnchor={anchor}
								className="fill-muted-foreground text-[11px]"
							>
								{deadline.label}
							</text>
						</g>
					);
				})}

				{/* X axis labels, thinned so they never collide. */}
				{points.map((point, index) =>
					index % labelStep === 0 || index === count - 1 ? (
						<text
							key={`x-${point.period}`}
							x={xFor(index, count)}
							y={PAD_TOP + PLOT_HEIGHT + 18}
							textAnchor="middle"
							className="fill-muted-foreground text-[11px]"
						>
							{point.label}
						</text>
					) : null,
				)}

				{/* Planned: dashed, quiet. It is the agreement, not the news. */}
				{plannedSegments.map((segment, index) =>
					segment.length === 1 ? (
						<circle
							key={`planned-dot-${index}`}
							cx={xFor(segment[0].index, count)}
							cy={yFor(segment[0].value)}
							r="3"
							className="fill-muted-foreground"
						/>
					) : (
						<polyline
							key={`planned-${index}`}
							points={pointsAttr(segment, count)}
							fill="none"
							className="stroke-muted-foreground"
							strokeWidth="2"
							strokeDasharray="6 4"
							strokeLinejoin="round"
							strokeLinecap="round"
						/>
					),
				)}

				{/* Actual: solid, heavier, with a marker on every reported period. */}
				{actualSegments.map((segment, index) => (
					<polyline
						key={`actual-${index}`}
						points={pointsAttr(segment, count)}
						fill="none"
						className="stroke-foreground"
						strokeWidth="2.5"
						strokeLinejoin="round"
						strokeLinecap="round"
					/>
				))}
				{points.map((point, index) =>
					point.actualScaled === null ? null : (
						<rect
							key={`marker-${point.period}`}
							x={xFor(index, count) - 3.5}
							y={yFor(point.actualScaled) - 3.5}
							width="7"
							height="7"
							className="fill-foreground"
						/>
					),
				)}

				{/* Axis frame. */}
				<line
					x1={PAD_LEFT}
					y1={PAD_TOP}
					x2={PAD_LEFT}
					y2={PAD_TOP + PLOT_HEIGHT}
					className="stroke-border"
					strokeWidth="1"
				/>
				<text
					x={PAD_LEFT}
					y={HEIGHT - 8}
					className="fill-muted-foreground text-[11px]"
				>
					Reporting period
				</text>
				<text
					x={WIDTH - PAD_RIGHT}
					y={HEIGHT - 8}
					textAnchor="end"
					className="fill-muted-foreground text-[11px]"
				>
					Cumulative accomplishment ({PRIMARY_METRIC.unit})
					{deadlines.length === 2 &&
						` · target moved to ${formatDate(targetCompletionDate)}`}
				</text>
			</svg>

			<p className="text-xs text-muted-foreground">
				Only approved reports are plotted. Periods with no approved report are
				left blank — the line is never joined across a figure nobody reported.
				Every value shown here is listed in the period table below.
			</p>
		</figure>
	);
}

/**
 * Shown instead of the chart when there is nothing to draw. A new deployment
 * has zero approved reports, and a broken axis is a worse answer than a
 * sentence explaining what has to happen first.
 */
export function SCurvePlaceholder({
	hasBaseline,
	approvedCount,
	canSubmit,
}: {
	hasBaseline: boolean;
	approvedCount: number;
	canSubmit: boolean;
}) {
	const title = !hasBaseline
		? "No planned baseline for this project"
		: "No approved figures to plot yet";

	return (
		<div className="rounded-xl border border-dashed bg-muted/20 px-6 py-14 text-center">
			<h3 className="text-base font-medium">{title}</h3>
			<div className="mx-auto mt-2 max-w-lg space-y-2 text-sm text-muted-foreground text-pretty">
				{!hasBaseline ? (
					<p>
						The curve compares reported accomplishment against the planned
						baseline. An administrator sets that baseline on the project before
						the first report is filed.
					</p>
				) : (
					<>
						<p>
							The curve appears once TWD approves a progress report. Approval is
							what makes a figure official — submitted reports are not plotted.
						</p>
						<p>
							{approvedCount === 0 && canSubmit
								? "Submit a report for a period, then wait for the General Manager to approve it."
								: "Reports are submitted by South Luzon Water and approved by the General Manager."}
						</p>
					</>
				)}
			</div>
		</div>
	);
}
