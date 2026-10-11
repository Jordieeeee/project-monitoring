import Link from "next/link";
import type { ComponentProps } from "react";
import type { VariantProps } from "class-variance-authority";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * A link that looks like a button.
 *
 * Always use this instead of `className={buttonVariants(...)}` on a `<Link>`:
 * the raw variant string still carries the base `border-transparent`, and
 * without `cn()` (tailwind-merge) it beats the variant's `border-border`, so
 * outline buttons render with no border at all.
 */
export function LinkButton({
	variant,
	size,
	className,
	...props
}: ComponentProps<typeof Link> & VariantProps<typeof buttonVariants>) {
	return (
		<Link
			data-slot="button"
			className={cn(buttonVariants({ variant, size }), className)}
			{...props}
		/>
	);
}

/** File routes use native anchors so navigation never prefetches file bytes. */
export function AnchorButton({ variant, size, className, ...props }:
  ComponentProps<"a"> & VariantProps<typeof buttonVariants>) {
  return <a data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
