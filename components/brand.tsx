import Image from "next/image";

import slwLockup from "@/public/brand/slw-lockup.png";
import twdSeal from "@/public/brand/twd-seal.png";
import { cn } from "@/lib/utils";

/**
 * THE TWO MARKS, and the rule that governs them.
 *
 * Tanauan Water District owns this system; South Luzon Water is the party it
 * monitors. Those are not equal positions and the interface must not imply
 * they are. So:
 *
 *  - The TWD seal carries the APPLICATION. It sits in the header band and on
 *    the sign-in screen, next to the system name. It appears exactly once per
 *    screen.
 *  - The SLW lockup appears only where SLW is the SUBJECT of what is being
 *    read — the organisation that filed the report in front of you. It is
 *    never a second header logo, and never sits beside the TWD seal as a peer.
 *
 * A government agency and its joint-venture contractor rendered side by side
 * at the same size reads as a partnership of equals, which misstates the
 * relationship this system exists to record.
 *
 * ASSET CONSTRAINTS (`assets/logo`, verified 2026-08-05). Both marks are
 * raster PNG with real alpha — there is no SVG, and no light/dark, horizontal
 * or symbol-only variant of either. Consequences, each handled rather than
 * ignored:
 *
 *  - Sizes below are chosen so the intrinsic pixels are at or above 2x. The
 *    TWD seal is 563x563, so 32px renders at 17x and 64px at 8x. The SLW
 *    lockup is 750x731.
 *  - The SLW lockup is a STACKED mark: symbol over "SOUTH LUZON WATER" over a
 *    two-line subsidiary tagline. Below roughly 56px of height that tagline
 *    stops being readable, so `SlwLockup` does not offer a smaller size and
 *    callers that have less room than that use the organisation's name as
 *    text instead. Cropping the symbol out would be inventing a variant the
 *    client has not supplied.
 *  - Neither mark is recoloured, stretched, rotated, or given an effect, and
 *    both keep their aspect ratio at every size. Both are legible on the
 *    surfaces they are actually placed on: the TWD seal has a white outer
 *    keyline that holds it against the navy header band, and both sit on
 *    plain card or navy surfaces, never on a busy one.
 */

/** Clear space, expressed as padding, so a mark never crowds its neighbour. */
const CLEAR_SPACE = "p-px";

export function TwdSeal({
	size = 32,
	className,
	priority = false,
}: {
	/** Rendered height and width in px. The seal is square. */
	size?: number;
	className?: string;
	priority?: boolean;
}) {
	return (
		<Image
			src={twdSeal}
			alt="Seal of the Tanauan Water District"
			width={size}
			height={size}
			priority={priority}
			className={cn("shrink-0 select-none", CLEAR_SPACE, className)}
		/>
	);
}

/**
 * The full South Luzon Water lockup. `height` must stay at or above 56 so the
 * subsidiary tagline inside the artwork remains readable — see the note above.
 */
export function SlwLockup({
	height = 56,
	className,
}: {
	height?: 56 | 64 | 72;
	className?: string;
}) {
	const width = Math.round((height * slwLockup.width) / slwLockup.height);
	return (
		<Image
			src={slwLockup}
			alt="South Luzon Water, a Manila Water and MWPV consortium subsidiary"
			width={width}
			height={height}
			className={cn("shrink-0 select-none", CLEAR_SPACE, className)}
		/>
	);
}

/**
 * Seal plus the institution's name, set as the application's identity. Used on
 * the sign-in screen and the public landing page, where the reader may not yet
 * know whose system this is.
 */
export function TwdLockup({
	sealSize = 56,
	className,
	priority = false,
}: {
	sealSize?: number;
	className?: string;
	priority?: boolean;
}) {
	return (
		<div className={cn("flex items-center gap-3.5", className)}>
			<TwdSeal size={sealSize} priority={priority} />
			<div className="min-w-0">
				<div className="text-sm leading-tight font-semibold tracking-tight">
					Tanauan Water District
				</div>
				<div className="text-xs leading-tight text-muted-foreground">
					Batangas, Philippines
				</div>
			</div>
		</div>
	);
}

/**
 * SLW named as the acting organisation, with its mark. This is the one place
 * the SLW artwork is used, and it is always attached to a statement about what
 * SLW did — never used as decoration.
 */
export function SlwAttribution({
	children,
	className,
}: {
	/** What SLW did, in the interface's own voice. */
	children: React.ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"flex items-center gap-4 rounded-lg border bg-muted/30 px-4 py-3",
				className,
			)}
		>
			<SlwLockup height={56} />
			<div className="min-w-0 text-sm leading-relaxed text-pretty">
				{children}
			</div>
		</div>
	);
}
