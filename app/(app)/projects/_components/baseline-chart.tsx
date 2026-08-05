import { formatPeriod } from "@/lib/periods";

/** Percentage string -> number in 0..100, or null when unusable. */
function toValue(raw: string): number | null {
	if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw)) return null;
	const value = Number(raw);
	return value >= 0 && value <= 100 ? value : null;
}

const WIDTH = 600;
const HEIGHT = 120;

/**
 * The planned curve, drawn from the same rows the table shows. Pure SVG — no
 * charting library, no client JavaScript — so it renders identically in the
 * editor and on the detail page.
 */
export function BaselineChart({
	rows,
	className,
}: {
	rows: { period: string; plannedPercentage: string }[];
	className?: string;
}) {
	const values = rows.map((row) => toValue(row.plannedPercentage));
	const usable = values.every((value) => value !== null) && rows.length > 1;

	if (!usable) {
		return (
			<div
				className={`flex h-24 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground ${className ?? ""}`}
			>
				{rows.length <= 1
					? "The curve appears once the project spans more than one period."
					: "Enter a valid percentage for every period to see the curve."}
			</div>
		);
	}

	const points = values.map((value, index) => {
		const x = (index / (rows.length - 1)) * WIDTH;
		const y = HEIGHT - ((value as number) / 100) * HEIGHT;
		return { x, y };
	});
	const line = points.map((point) => `${point.x},${point.y}`).join(" ");
	const area = `0,${HEIGHT} ${line} ${WIDTH},${HEIGHT}`;
	const first = rows[0];
	const last = rows[rows.length - 1];

	return (
		<figure className={className}>
			<svg
				viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
				preserveAspectRatio="none"
				className="h-24 w-full rounded-lg border bg-muted/20"
				role="img"
				aria-label={`Planned cumulative accomplishment rising from ${first.plannedPercentage}% in ${formatPeriod(first.period)} to ${last.plannedPercentage}% in ${formatPeriod(last.period)} across ${rows.length} periods.`}
			>
				<line
					x1="0"
					y1={HEIGHT / 2}
					x2={WIDTH}
					y2={HEIGHT / 2}
					className="stroke-chart-grid"
					strokeWidth="1"
					strokeDasharray="4 4"
					vectorEffect="non-scaling-stroke"
				/>
				<polygon points={area} className="fill-chart-planned/10" />
				<polyline
					points={line}
					fill="none"
					className="stroke-chart-planned"
					strokeWidth="2"
					strokeLinejoin="round"
					strokeLinecap="round"
					vectorEffect="non-scaling-stroke"
				/>
			</svg>
			<figcaption className="mt-1 flex justify-between text-xs text-muted-foreground">
				<span>
					{formatPeriod(first.period)} · {first.plannedPercentage}%
				</span>
				<span className="text-foreground/60">50% reference line</span>
				<span>
					{formatPeriod(last.period)} · {last.plannedPercentage}%
				</span>
			</figcaption>
		</figure>
	);
}
