import { TwdSeal } from "@/components/brand";
import { cn } from "@/lib/utils";

/**
 * The loading state for a screen that has no skeleton of its own.
 *
 * WHERE THIS DOES AND DOES NOT BELONG. CLAUDE.md §10 says loading states are
 * skeletons that mirror the final layout, never spinners — and that stands,
 * because a skeleton tells you what is coming and a spinner only tells you to
 * wait. The routes that carry the product's weight (the portfolio, the
 * registry, the review queue, the report screens) keep their own `loading.tsx`
 * skeletons and are untouched.
 *
 * This is for the routes that have no skeleton worth drawing — the forms at
 * `/projects/new`, `/projects/[id]/edit`, `/reports/new`, `/reports/[id]/edit`,
 * and the root-level hop through `/` — where the alternative today is a blank
 * white screen. A blank screen during a route change reads as a broken link;
 * the District's seal reads as "this is loading, and you are still in the
 * right system."
 *
 * MOTION. One arc sweeps around the seal at 1.1s linear. It animates
 * `transform` only, and it earns its loop because a progress indicator that
 * does not move is indistinguishable from a page that has frozen. The seal
 * itself never rotates: it carries text and the District's name, and a
 * spinning government seal is undignified as well as unreadable.
 *
 * THE ARC IS TAPERED, AND THERE IS NO TRACK BEHIND IT (2026-09-09; it used to
 * be a flat quarter-turn on a full grey ring). A stroke that fades from solid
 * at its head to nothing at its tail states a direction of travel, which a
 * uniform arc has to rely on motion alone to convey — and it is the one part
 * of a loading screen that has to keep working when the motion is taken away.
 *
 * 🔴 The fade is a `linearGradient` on the STROKE, and it is deliberately not
 * a `conic-gradient` with a mask. Both draw this shape; only the stroke keeps
 * `stroke-linecap="round"`, which is what gives the head its cap instead of a
 * cut edge, and only the stroke inherits `currentColor` so the whole thing
 * still resolves through `--primary` and needs no second colour decision per
 * theme. The gradient is spatial rather than angular — colour maps to position
 * in the box, not to degrees along the path — which is visible only when the
 * arc is standing still, and it is standing still exactly when nobody is
 * watching it move.
 *
 * The `@media (prefers-reduced-motion: reduce)` block in `app/globals.css`
 * neutralises the sweep for anyone who has asked for that. Three quarters of a
 * circle with one solid end still reads as a deliberate progress ring when it
 * is frozen, which is the job the old design gave to a visible gap in a track.
 */

/*
  A constant id, not `useId`: this renders in `loading.tsx`, which is a server
  component, and hooks are not available there. Only one loader is ever on
  screen — it is a route boundary — and two would share an identical gradient
  definition anyway, so the collision is inert.
*/
const ARC_GRADIENT_ID = "branded-loader-arc";
export function BrandedLoader({
	label = "Loading…",
	/** `page` fills the routed area; `screen` fills the viewport. */
	fill = "page",
	className,
}: {
	label?: string;
	fill?: "page" | "screen";
	className?: string;
}) {
	return (
		<div
			role="status"
			aria-live="polite"
			className={cn(
				"flex flex-col items-center justify-center gap-5 px-6",
				fill === "screen" ? "min-h-dvh" : "min-h-[60vh] py-20",
				className,
			)}
		>
			<div className="relative grid size-24 place-items-center">
				{/*
				  The sweeping arc. `motion-safe:` rather than a bare animation so
				  the static arc is what a reduced-motion user gets, without relying
				  on the global override alone.
				*/}
				<svg
					aria-hidden="true"
					viewBox="0 0 100 100"
					className="absolute inset-0 size-full text-primary motion-safe:animate-[spin_1.1s_linear_infinite]"
				>
					<defs>
						{/*
						  Diagonal, not vertical: a vertical axis gives the arc the same
						  opacity on both sides at the same height, which reads as a ring
						  pulsing rather than a head pulling a tail.
						*/}
						<linearGradient
							id={ARC_GRADIENT_ID}
							x1="0"
							y1="0"
							x2="1"
							y2="1"
						>
							<stop offset="0%" stopColor="currentColor" stopOpacity="1" />
							<stop offset="55%" stopColor="currentColor" stopOpacity="0.5" />
							<stop offset="100%" stopColor="currentColor" stopOpacity="0" />
						</linearGradient>
					</defs>

					{/*
					  Three quarters of a turn. r=45 with a 7-wide stroke puts the outer
					  edge at 48.5 of a 50 half-box — inside the viewBox at every size —
					  and the inner edge at 41.5, which is 79px across at the rendered
					  96px and so clears the 56px seal with room on every side.
					  2πr ≈ 282.7, and 270° of that is 212.
					*/}
					<circle
						cx="50"
						cy="50"
						r="45"
						fill="none"
						stroke={`url(#${ARC_GRADIENT_ID})`}
						strokeWidth="7"
						strokeLinecap="round"
						strokeDasharray="212 283"
						/* Start the arc at 12 o'clock rather than 3. */
						transform="rotate(-90 50 50)"
					/>
				</svg>

				<TwdSeal size={56} />
			</div>

			<p className="text-sm text-muted-foreground text-pretty">{label}</p>
		</div>
	);
}
