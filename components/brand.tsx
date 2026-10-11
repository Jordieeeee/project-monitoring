import Image from "next/image";

import twdSeal from "@/public/brand/twd-seal.png";
import { cn } from "@/lib/utils";

/** TWD branding for the internal project and document repository. */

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
