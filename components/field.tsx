import { AlertCircle } from "lucide-react";
import { Children, cloneElement, isValidElement, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Id of the hint paragraph for a control. Exported so a caller that composes
 * its own control — the report form's figure-plus-comparison block — can point
 * `aria-describedby` at the same element this component renders, rather than
 * inventing a second convention.
 */
export function hintId(htmlFor: string): string {
	return `${htmlFor}-hint`;
}

export function errorId(htmlFor: string): string {
	return `${htmlFor}-error`;
}

/**
 * The ids a control should be described by, given what this Field is showing.
 * Returns undefined when there is nothing to describe, so it can go straight
 * onto `aria-describedby`.
 */
export function describedBy(
	htmlFor: string,
	options: { hint?: boolean; error?: boolean; extra?: string },
): string | undefined {
	const ids = [
		options.hint ? hintId(htmlFor) : null,
		options.error ? errorId(htmlFor) : null,
		options.extra ?? null,
	].filter(Boolean);
	return ids.length > 0 ? ids.join(" ") : undefined;
}

/**
 * One labelled form control with its hint and its server-side error rendered
 * directly beneath it. Errors are strings from the action result, never thrown.
 *
 * The hint and the error are wired to the control with `aria-describedby`: a
 * screen reader user has to hear "Required. South Luzon Water will see this
 * comment" as part of the field, not as loose text somewhere after it. When the
 * child is a single element this component attaches the ids itself and merges
 * any `aria-describedby` already on it; a caller composing a more complicated
 * control uses `describedBy()` above and wires it by hand.
 */
export function Field({
	label,
	htmlFor,
	hint,
	errors,
	className,
	subgrid = false,
	action,
	children,
}: {
	label: string;
	htmlFor: string;
	hint?: string;
	errors?: string[];
	className?: string;
	/**
	 * A control rendered right-aligned on the LABEL'S OWN ROW (unused today; it
	 * was written for a "Forgot password?" link beside a password field).
	 *
	 * It belongs on that row rather than under the input or under the submit
	 * button for a reason worth keeping: someone reaches for it at the moment
	 * the password will not come to mind, which is while they are looking at
	 * the password label, not after they have scrolled past the button. Putting
	 * it below the field also puts it between the field and its own error
	 * message, which is where the eye is least able to spare it.
	 *
	 * It is NOT inside the `<label>`: a link nested in a label is activated by
	 * clicking the label text, so half the label becomes a navigation trap.
	 */
	action?: ReactNode;
	/**
	 * Share the parent grid's rows instead of stacking independently.
	 *
	 * Two Fields side by side in a `sm:grid-cols-2` normally each lay
	 * themselves out, so a column whose hint is absent — or wraps to one line
	 * where its neighbour wraps to two — puts its control on a different
	 * baseline and the row reads as misaligned. With `subgrid` the label, hint,
	 * control and error each occupy a row of the PARENT grid, so they line up
	 * across columns whatever the copy does.
	 *
	 * The parent must declare four rows, e.g.
	 * `grid sm:grid-cols-2 sm:grid-rows-[auto_auto_auto_auto]`.
	 *
	 * The hint and error placeholders render as empty divs when absent: an
	 * omitted element would collapse the subgrid row mapping and put the
	 * control back on the wrong row.
	 */
	subgrid?: boolean;
	children: ReactNode;
}) {
	const hasError = Boolean(errors?.length);
	const description = describedBy(htmlFor, {
		hint: Boolean(hint),
		error: hasError,
	});

	// A single element child gets the ids attached for it. Anything else — a
	// composed control, a fragment — is the caller's responsibility.
	const only = Children.toArray(children);
	const first = only[0];
	const control =
		description && only.length === 1 && isValidElement(first)
			? cloneElement(first as React.ReactElement<Record<string, unknown>>, {
					"aria-describedby": [
						(first.props as Record<string, unknown>)["aria-describedby"],
						description,
					]
						.filter(Boolean)
						.join(" "),
				})
			: children;

	/*
	  One label row, shared by both branches. Without an `action` it is the bare
	  `<label>` this component has always rendered — same element, same classes,
	  so nothing about the existing forms moves. With one, the label and the
	  action sit on a baseline-aligned row, and `gap-3` keeps the two apart at
	  320px where "Password" and "Forgot password?" are close to filling it.
	*/
	const labelRow = action ? (
		<div className="flex items-baseline justify-between gap-3">
			<label
				htmlFor={htmlFor}
				className="block text-sm leading-none font-medium"
			>
				{label}
			</label>
			{action}
		</div>
	) : (
		<label htmlFor={htmlFor} className="block text-sm leading-none font-medium">
			{label}
		</label>
	);

	if (subgrid) {
		return (
			<div
				className={cn(
					"space-y-2 sm:row-span-4 sm:grid sm:grid-rows-subgrid sm:gap-2 sm:space-y-0",
					className,
				)}
			>
				{labelRow}
				<div>
					{hint && (
						<p
							id={hintId(htmlFor)}
							className="text-xs leading-normal text-muted-foreground text-pretty"
						>
							{hint}
						</p>
					)}
				</div>
				<div>{control}</div>
				<div>
					{hasError && (
						<p
							id={errorId(htmlFor)}
							role="alert"
							className="flex items-start gap-1.5 text-sm text-destructive"
						>
							<AlertCircle
								aria-hidden="true"
								className="mt-0.5 size-4 shrink-0"
							/>
							<span className="text-pretty">{errors?.[0]}</span>
						</p>
					)}
				</div>
			</div>
		);
	}

	return (
		<div className={cn("space-y-2", className)}>
			{labelRow}
			{hint && (
				<p
					id={hintId(htmlFor)}
					className="text-xs leading-normal text-muted-foreground text-pretty"
				>
					{hint}
				</p>
			)}
			{control}
			{hasError && (
				<p
					id={errorId(htmlFor)}
					role="alert"
					className="flex items-start gap-1.5 text-sm text-destructive"
				>
					<AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
					<span className="text-pretty">{errors?.[0]}</span>
				</p>
			)}
		</div>
	);
}
