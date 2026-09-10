"use client"

import { Accordion as AccordionPrimitive } from "@base-ui/react/accordion"
import { ChevronDownIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/*
  Generated with `npx shadcn@latest add accordion`, then corrected against the
  installed package's own documentation
  (`node_modules/@base-ui/react/docs/react/components/accordion.md`). Four
  changes from what the CLI emitted, each of which was a defect here:

  1. 🔴 It wrote `import { cn } from "cn"`, and npm duly installed an unrelated
     package called `cn` from the registry to satisfy it. The helper is
     `@/lib/utils`, as in every other primitive in this folder. The stray
     dependency was uninstalled.
  2. 🔴 It put the height transition and the `data-starting-style` /
     `data-ending-style` variants on an inner `<div>`. Base UI sets those
     attributes and `--accordion-panel-height` on the PANEL, and Tailwind's
     `data-*` variants compile to `&[data-…]` — matching the element they are
     written on, not an ancestor. On the inner div they would never match and
     the panel would jump open. They are on the Panel here, as documented.
  3. It animated with `animate-accordion-down` / `animate-accordion-up`, two
     keyframes that do not exist in this project's `globals.css`, so the panel
     would have appeared instantly with a dead class name on it.
  4. The chevron was two icons swapped by `hidden`, which cannot animate. One
     icon that rotates, keyed on `data-panel-open` — the attribute the package
     documents — instead.

  Durations and easing are this product's tokens rather than the doc's literal
  150ms: entrances at `--duration-enter`, exits faster at `--duration-exit`,
  `ease-out` (§10).
*/

function Accordion({ className, ...props }: AccordionPrimitive.Root.Props) {
  return (
    <AccordionPrimitive.Root
      data-slot="accordion"
      className={cn("flex w-full flex-col", className)}
      {...props}
    />
  )
}

function AccordionItem({ className, ...props }: AccordionPrimitive.Item.Props) {
  return (
    <AccordionPrimitive.Item
      data-slot="accordion-item"
      className={cn("border-b border-border", className)}
      {...props}
    />
  )
}

function AccordionTrigger({
  className,
  children,
  ...props
}: AccordionPrimitive.Trigger.Props) {
  return (
    <AccordionPrimitive.Header className="flex">
      <AccordionPrimitive.Trigger
        data-slot="accordion-trigger"
        className={cn(
          "group/accordion-trigger flex flex-1 cursor-pointer items-start justify-between gap-4 rounded-sm py-3.5 text-left text-sm leading-relaxed font-medium text-pretty outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
          className
        )}
        {...props}
      >
        {children}
        {/*
          `transform` only — what §10 permits, and what the one global
          `prefers-reduced-motion` block strips, so a reader who has asked for
          less motion simply gets a chevron pointing the other way.
        */}
        <ChevronDownIcon
          data-slot="accordion-trigger-icon"
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-enter) ease-out group-data-panel-open/accordion-trigger:rotate-180"
        />
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  )
}

function AccordionContent({
  className,
  children,
  ...props
}: AccordionPrimitive.Panel.Props) {
  return (
    /*
      Base UI measures the panel and writes `--accordion-panel-height` onto it,
      so the height has a real number to travel to and `height: auto` — which
      cannot be transitioned — is never needed.

      🟡 A height transition is a deliberate departure from §10's "transform
      and opacity only". There is no transform that reveals content of unknown
      height: `scaleY` would squash the text as it grew, which is worse than no
      animation on a wall of reading text. The departure is contained — one
      property, on one primitive, inside the product's own tokens — and it
      costs nothing under reduced motion, because the global block's
      `transition-property` allowlist drops `height` and leaves a panel that
      simply appears.
    */
    <AccordionPrimitive.Panel
      data-slot="accordion-content"
      className="h-(--accordion-panel-height) overflow-hidden text-sm transition-[height] duration-(--duration-enter) ease-out data-ending-style:h-0 data-ending-style:duration-(--duration-exit) data-starting-style:h-0"
      {...props}
    >
      <div className={cn("pb-3.5", className)}>{children}</div>
    </AccordionPrimitive.Panel>
  )
}

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent }
