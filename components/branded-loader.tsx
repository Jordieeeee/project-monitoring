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
 * MOTION. One ring sweeps around the seal at 1.1s linear — the only looping
 * animation in this product, and it earns it because a progress indicator that
 * does not move is indistinguishable from a page that has frozen. It animates
 * `transform` only. The seal itself never rotates: it carries text and the
 * District's name, and a spinning government seal is undignified as well as
 * unreadable.
 *
 * The `@media (prefers-reduced-motion: reduce)` block in `app/globals.css`
 * neutralises the sweep for anyone who has asked for that. The ring is drawn
 * with a visible static gap, so when the motion is removed it still reads as a
 * deliberate progress ring rather than as a rendering fault.
 */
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
				  The sweeping ring. `motion-safe:animate-spin` rather than a bare
				  `animate-spin` so the static ring is what a reduced-motion user
				  gets, without relying on the global override alone.
				*/}
				<svg
					aria-hidden="true"
					viewBox="0 0 100 100"
					className="absolute inset-0 size-full motion-safe:animate-[spin_1.1s_linear_infinite]"
				>
					<circle
						cx="50"
						cy="50"
						r="46"
						fill="none"
						className="stroke-border"
						strokeWidth="3"
					/>
					{/* A quarter-turn arc: 2πr ≈ 289, so 72 on / 217 off. */}
					<circle
						cx="50"
						cy="50"
						r="46"
						fill="none"
						className="stroke-primary"
						strokeWidth="3"
						strokeLinecap="round"
						strokeDasharray="72 217"
					/>
				</svg>

				<TwdSeal size={56} />
			</div>

			<p className="text-sm text-muted-foreground text-pretty">{label}</p>
		</div>
	);
}
