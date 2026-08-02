import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * One labelled form control with its server-side error rendered directly
 * beneath it. Errors are strings from the action result, never thrown.
 */
export function Field({
	label,
	htmlFor,
	hint,
	errors,
	className,
	children,
}: {
	label: string;
	htmlFor: string;
	hint?: string;
	errors?: string[];
	className?: string;
	children: ReactNode;
}) {
	const errorId = `${htmlFor}-error`;
	const hintId = `${htmlFor}-hint`;
	const hasError = Boolean(errors?.length);

	return (
		<div className={cn("space-y-1.5", className)}>
			<label htmlFor={htmlFor} className="block text-sm font-medium">
				{label}
			</label>
			{hint && (
				<p id={hintId} className="text-xs text-muted-foreground">
					{hint}
				</p>
			)}
			{children}
			{hasError && (
				<p id={errorId} role="alert" className="text-sm text-destructive">
					{errors?.[0]}
				</p>
			)}
		</div>
	);
}
