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
 * and the General Manager never approved does not exist. Ended periods with no
 * approved figure get a dotted vertical rule so the gap is a stated absence
 * rather than a coincidence of the line ending.
 *
 * LABELLING. Both series are labelled at their own last point, so reading the
 * chart never requires a trip to the legend and back. They are also
 * distinguishable with no colour at all: planned is a thin dashed line, actual
 * is a heavy solid line carrying a square marker on every reported period.
 *
 * NO DRAW-ON ANIMATION, deliberately. A General Manager checking variance
 * thirty seconds before a board meeting must never wait for a curve to draw
 * itself.
 *
 * ACCESSIBILITY. This chart is decorative in the strict sense — it carries no
 * value that is not also in the period table directly beneath it. That table is
 * the text alternative: it lists planned, actual, variance and status for every
 * period plotted here, is keyboard-navigable, and is announced by its caption.
 * The chart itself is a single `role="img"` with a summary label, so a screen
 * reader is never walked through hundreds of meaningless path nodes.
 */

const WIDTH = 800;
const HEIGHT = 320;
const PAD_LEFT = 52;
/** Wide enough for the end-of-line series labels to sit inside the frame. */
const PAD_RIGHT = 104;
const PAD_TOP = 34;
const PAD_BOTTOM = 48;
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
		last.variance
			? `At ${last.label} the project is ${last.variance.text.toLowerCase()}.`
			: "",
		gaps
			? "Periods without an approved report are left blank rather than joined up."
			: "",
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
				className={dashed ? "stroke-chart-planned" : "stroke-chart-actual"}
				strokeWidth={dashed ? 1.5 : 2.5}
				strokeDasharray={dashed ? "6 4" : undefined}
				strokeLinecap="round"
			/>
			{!dashed && (
				<rect x="12" y="1" width="6" height="6" className="fill-chart-actual" />
			)}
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
	const lastActualIndex = points.findLastIndex((point) => point.actual !== null);
	const lastPlannedIndex = points.findLastIndex(
		(point) => point.planned !== null,
	);

	const labelStep = Math.max(1, Math.ceil(count / MAX_X_LABELS));

	/** Ended periods carrying no approved figure — the gaps, stated as gaps. */
	const gapIndexes = points.flatMap((point, index) =>
		point.hasEnded && point.actualScaled === null ? [index] : [],
	);

	/**
	 * Deadlines as vertical rules, not as extra curves. The planned baseline is
	 * locked to the schedule it was drawn against (CLAUDE.md §4), so a revised
	 * completion date moves the finish line, not the curve — two thin markers
	 * say that without turning the chart into spaghetti. The two are told apart
	 * by dash pattern AND by stacked label rows, so a revision that lands one
	 * period away from the original does not produce overlapping text.
	 */
	const deadlines = [
		originalTargetCompletionDate
			? {
					key: "original",
					label: "Original target",
					date: originalTargetCompletionDate,
					period: periodOf(originalTargetCompletionDate),
					dash: "1 4",
					row: 1,
				}
			: null,
		{
			key: "target",
			label: originalTargetCompletionDate
				? "Revised target"
				: "Target completion",
			date: targetCompletionDate,
			period: periodOf(targetCompletionDate),
			dash: "5 3",
			row: 0,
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
					<LegendSwatch dashed={false} />
					<span className="font-medium">
						Approved actual
						{lastActual && (
							<span className="num ml-1">
								({lastActual.actual}
								{PRIMARY_METRIC.unit} at {lastActual.label})
							</span>
						)}
					</span>
				</span>
				<span className="flex items-center gap-2">
					<LegendSwatch dashed />
					<span className="text-muted-foreground">
						Planned baseline
						{lastPlanned && (
							<span className="num ml-1">
								(ends {lastPlanned.planned}
								{PRIMARY_METRIC.unit})
							</span>
						)}
					</span>
				</span>
				<span className="flex items-center gap-2 text-muted-foreground">
					<span
						aria-hidden="true"
						className="h-3 w-3 rounded-xs bg-status-overdue ring-1 ring-inset ring-status-overdue-foreground/40"
					/>
					Overdue period — nothing submitted
				</span>
			</figcaption>

			{/*
			  RESPONSIVE STRATEGY: SCROLL, DO NOT SHRINK.

			  An SVG scaled to 375px renders its 11px axis labels at about 5px —
			  the period keys, the tick values and the two series labels all become
			  an unreadable smear, which is worse than not drawing the chart at
			  all. So below `sm` the figure keeps its drawn width and scrolls
			  sideways inside its own container: the type stays at its designed
			  size and the reader swipes along the time axis, which is the axis
			  they actually want to travel.

			  This is the one horizontal scroller in the product, and it is
			  legitimate precisely because the thing being scrolled is a
			  continuous axis rather than a set of columns — nothing is hidden,
			  the same curve simply continues. The scroll container is keyboard
			  focusable so it can be panned without a pointer, and the period
			  table underneath carries every figure for anyone who would rather
			  not scroll at all.
			*/}
			<div
				tabIndex={0}
				role="group"
				aria-label="Scrollable chart. The same figures are listed in the period table below."
				className="-mx-4 overflow-x-auto px-4 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:mx-0 sm:overflow-visible sm:px-0"
			>
			<svg
				viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
				className="w-full min-w-[36rem] rounded-xl border bg-card sm:min-w-0"
				role="img"
				aria-label={summaryLabel(points)}
			>
				{/* Overdue periods, banded behind everything: silence made visible. */}
				{points.map((point, index) =>
					point.state === "OVERDUE" ? (
						<rect
							key={`overdue-${point.period}`}
							x={
								xFor(index, count) -
								Math.min(14, PLOT_WIDTH / Math.max(count, 1) / 2)
							}
							y={PAD_TOP}
							width={Math.min(28, PLOT_WIDTH / Math.max(count, 1))}
							height={PLOT_HEIGHT}
							className="fill-status-overdue"
						/>
					) : null,
				)}

				{/*
				  Every ended period with no approved figure, marked. The line
				  breaking is the evidence; this rule is the statement that
				  something was supposed to be there.
				*/}
				{gapIndexes.map((index) => (
					<line
						key={`gap-${points[index].period}`}
						x1={xFor(index, count)}
						y1={PAD_TOP}
						x2={xFor(index, count)}
						y2={PAD_TOP + PLOT_HEIGHT}
						className="stroke-muted-foreground/35"
						strokeWidth="1"
						strokeDasharray="2 4"
					/>
				))}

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
								className={
									tick === 0 ? "stroke-chart-grid" : "stroke-chart-grid/70"
								}
								strokeWidth="1"
							/>
							<text
								x={PAD_LEFT - 10}
								y={y + 4}
								textAnchor="end"
								className="fill-muted-foreground font-mono text-[11px] tabular-nums"
							>
								{tick}
								{PRIMARY_METRIC.unit}
							</text>
						</g>
					);
				})}

				{/* Deadlines, on stacked label rows so two never collide. */}
				{deadlines.map((deadline) => {
					const x = xFor(deadline.index, count);
					const anchor = x > WIDTH - PAD_RIGHT - 90 ? "end" : "start";
					const y = PAD_TOP - 10 - deadline.row * 13;
					return (
						<g key={deadline.key}>
							<line
								x1={x}
								y1={y + 3}
								x2={x}
								y2={PAD_TOP + PLOT_HEIGHT}
								className="stroke-foreground/45"
								strokeWidth="1"
								strokeDasharray={deadline.dash}
							/>
							<text
								x={anchor === "end" ? x - 5 : x + 5}
								y={y}
								textAnchor={anchor}
								className="fill-muted-foreground text-[11px]"
							>
								{deadline.label}
								<tspan className="font-mono"> · {formatDate(deadline.date)}</tspan>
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
							className="fill-muted-foreground font-mono text-[11px] tabular-nums"
						>
							{point.label}
						</text>
					) : null,
				)}

				{/* Planned: thin, dashed, quiet. It is the agreement, not the news. */}
				{plannedSegments.map((segment, index) =>
					segment.length === 1 ? (
						<circle
							key={`planned-dot-${index}`}
							cx={xFor(segment[0].index, count)}
							cy={yFor(segment[0].value)}
							r="3"
							className="fill-chart-planned"
						/>
					) : (
						<polyline
							key={`planned-${index}`}
							points={pointsAttr(segment, count)}
							fill="none"
							className="stroke-chart-planned"
							strokeWidth="1.5"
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
						className="stroke-chart-actual"
						strokeWidth="2.75"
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
							className="fill-chart-actual"
						/>
					),
				)}

				{/*
				  DIRECT LABELS at the end of each series. This is what removes the
				  legend round-trip: the reader's eye lands on the line and the line
				  says what it is.
				*/}
				{/*
				  🔴 THEY ARE PUSHED APART WHEN THEY COINCIDE. A project that is
				  exactly on plan ends both curves on the same point, and both labels
				  were then drawn at the same x and y — "Planned" and "Actual"
				  overprinted into unreadable mush, which is precisely the case a
				  reader most wants to read. Measured in the browser: both at
				  x:813 y:572. When the two anchors are within a line's height of each
				  other, "Actual" keeps the point's own baseline and "Planned" drops
				  below it. Only Planned moves: raising Actual instead pushed it into
				  the "Target completion" caption that sits along the top of the plot,
				  which is how the first attempt at this traded one collision for
				  another.
				*/}
				{(() => {
					const plannedShown =
						lastPlannedIndex >= 0 &&
						points[lastPlannedIndex].plannedScaled !== null;
					const actualShown =
						lastActualIndex >= 0 &&
						points[lastActualIndex].actualScaled !== null;
					if (!plannedShown && !actualShown) return null;

					const plannedX = plannedShown
						? xFor(lastPlannedIndex, count)
						: null;
					const plannedY = plannedShown
						? yFor(points[lastPlannedIndex].plannedScaled as number)
						: null;
					const actualX = actualShown ? xFor(lastActualIndex, count) : null;
					const actualY = actualShown
						? yFor(points[lastActualIndex].actualScaled as number)
						: null;

					const collide =
						plannedShown &&
						actualShown &&
						Math.abs((plannedX as number) - (actualX as number)) < 24 &&
						Math.abs((plannedY as number) - (actualY as number)) < 12;

					return (
						<>
							{plannedShown && (
								<text
									x={(plannedX as number) + 8}
									y={(plannedY as number) + (collide ? 17 : 4)}
									className="fill-chart-planned text-[11px] font-medium"
								>
									Planned
								</text>
							)}
							{actualShown && (
								<text
									x={(actualX as number) + 8}
									y={(actualY as number) + 4}
									className="fill-chart-actual text-[11px] font-semibold"
								>
									Actual
								</text>
							)}
						</>
					);
				})()}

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
					y={HEIGHT - 10}
					className="fill-muted-foreground text-[11px]"
				>
					Reporting period
				</text>
				<text
					x={WIDTH - PAD_RIGHT}
					y={HEIGHT - 10}
					textAnchor="end"
					className="fill-muted-foreground text-[11px]"
				>
					Cumulative accomplishment ({PRIMARY_METRIC.unit})
				</text>
			</svg>
			</div>

			<p className="text-xs leading-normal text-muted-foreground text-pretty sm:hidden">
				Swipe the chart sideways to follow the whole schedule, or read the same
				figures in the table below.
			</p>

			<p className="text-xs leading-normal text-muted-foreground text-pretty">
				Only approved reports are plotted. Periods with no approved report are
				left blank and marked with a dotted rule — the line is never joined
				across a figure nobody reported. Every value shown here is listed in the
				period table below.
				{deadlines.length === 2 && (
					<>
						{" "}
						The target completion date was revised to{" "}
						<span className="num">{formatDate(targetCompletionDate)}</span>; the
						planned baseline is fixed to the schedule it was drawn against and
						is not re-cut.
					</>
				)}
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
			<h3 className="text-base font-semibold tracking-tight">{title}</h3>
			<div className="mx-auto mt-2 max-w-lg space-y-2 text-sm leading-relaxed text-muted-foreground text-pretty">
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
