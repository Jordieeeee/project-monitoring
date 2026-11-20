import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  // `transition-all` was animating every property including layout ones; the
  // list below is exactly what changes on hover, focus and press. The press
  // feedback is a 0.98 scale rather than the old 1px nudge: scale reads as the
  // control yielding under the finger, a nudge reads as the layout shifting.
  // 140ms with a strong ease-out — the movement is visible in frame one, which
  // is the whole point of press feedback.
  "group/button inline-flex cursor-pointer shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap outline-none select-none transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--duration-press) ease-(--ease-out) focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        outline:
          "border-border bg-card text-secondary-foreground hover:bg-secondary aria-expanded:bg-secondary dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "border-border bg-secondary text-secondary-foreground hover:bg-border aria-expanded:bg-border",
        // A REAL ghost (2026-11-19): no border, no fill until hover. It used to
        // be byte-for-byte the outline style, which left the system with two
        // names for one weight and no low-emphasis control at all — so every
        // secondary action on a row competed equally with the one that mattered.
        ghost:
          "bg-transparent text-secondary-foreground hover:bg-secondary aria-expanded:bg-secondary dark:hover:bg-muted/50",
        // A coloured secondary action (2026-11-20): primary-blue text on a blue
        // tint with a visible border, filling solid on hover. For a row or card
        // action that must be easy to find but is NOT destructive — Archive on a
        // project card deletes nothing, so it must not be red. Measured: label
        // 7.33:1 light / 6.44:1 dark on its fill, 8.28 / 9.04 on hover; border
        // 3.09 / 3.92 against the card, so the control's edge clears 3:1.
        // 🔴 The dark fill needs its own `dark:hover:` / `dark:aria-expanded:`:
        // `dark:bg-primary/15` outranks a plain `hover:bg-primary`, so hovering
        // in dark mode used to keep the dim fill while the label turned dark.
        tinted:
          "border-primary/60 bg-secondary text-primary hover:border-primary hover:bg-primary hover:text-primary-foreground aria-expanded:bg-primary aria-expanded:text-primary-foreground dark:bg-primary/15 dark:hover:bg-primary dark:aria-expanded:bg-primary",
        destructive:
          "border-destructive/30 bg-destructive/10 text-destructive hover:border-destructive/50 hover:bg-destructive/20 focus-visible:border-destructive focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "border-border bg-secondary text-secondary-foreground hover:bg-border",
      },
      // Sizes are one step roomier than the shadcn defaults. This product is
      // used by people in a hurry, minutes before a board meeting, on desktop
      // — a 32px target with 10px of side padding reads as a toolbar control,
      // not as a decision. `xs`/`sm` keep the old compact metrics for controls
      // that sit inside table rows.
      size: {
        default:
          "h-11 gap-2 px-4 md:h-10 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 gap-2 px-4 text-[0.9375rem] has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-9",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-8 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
