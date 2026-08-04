import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * A whole-form failure, said in the interface's voice.
 *
 * Distinct from `Field` errors, which sit beside the control that caused them.
 * This is for the case with no single offending field: the report was already
 * submitted, the project was archived while the form was open, the decision was
 * taken by someone else first. Those are all "the world moved" errors, and the
 * reader needs to be told what happened before being told what to do.
 *
 * `role="alert"` so it is announced the moment it appears, which is the point —
 * the submit button has just re-enabled and nothing else on screen changed.
 */
export function FormAlert({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<p
			role="alert"
			className={cn(
				"flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/8 px-4 py-3 text-sm text-destructive text-pretty",
				className,
			)}
		>
			<AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
			<span>{children}</span>
		</p>
	);
}
