"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { XIcon } from "lucide-react"

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      // Base UI skips the backdrop of a dialog opened from inside another
      // (the project drawer counts). Since 2026-11-20 that drawer has no
      // backdrop of its own on desktop, so its confirmations floated over an
      // undimmed page; a confirmation always dims what it interrupts.
      forceRender
      data-slot="dialog-overlay"
      className={cn(
        // Enter 180ms, exit 120ms. Dismissal is the system responding to a
        // decision already made, so it gets out of the way faster than it
        // arrived.
        "fixed inset-0 isolate z-50 bg-foreground/15 ease-(--ease-out) supports-backdrop-filter:backdrop-blur-[2px] data-open:animate-in data-open:fade-in-0 data-open:duration-(--duration-enter) data-closed:animate-out data-closed:fade-out-0 data-closed:duration-(--duration-exit)",
        className
      )}
      {...props}
    />
  )
}

/**
 * 🔴 `showCloseButton` DEFAULTS TO FALSE HERE, WHICH IS A DEVIATION FROM THE
 * SHADCN DEFAULT AND IS DELIBERATE (TWD's call, 2026-09-09).
 *
 * Every dialog in this product ends in a footer that already carries a
 * labelled way out — "Stay signed in", "Cancel", "Keep project", "Close" —
 * because these are confirmations for government records and the safe option
 * has to be a word, not a glyph. A header X alongside that is a second control
 * doing the same job on the same screen: redundant, a smaller target (32px
 * against 36px), and it takes the top-right corner away from the title.
 *
 * Dismissal is not reduced. Escape and an outside press both still close, and
 * Base UI's requirement that a `Dialog.Close` live inside the popup — so a
 * touch screen reader can escape it — is met by the footer button in every
 * case. Pass `showCloseButton` explicitly if a dialog ever ships WITHOUT a
 * labelled control in its footer; that is the case this default would get
 * wrong, and there is no such dialog today.
 */
function DialogContent({
  className,
  children,
  showCloseButton = false,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean
}) {
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          // A modal keeps `transform-origin: center` — unlike a popover it is
          // not anchored to a trigger, so it belongs to the viewport. It
          // scales from 96%, never from 0: nothing in the real world appears
          // out of nothing.
          "fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-5 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10 ease-(--ease-out) outline-none sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-96 data-open:duration-(--duration-enter) data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-96 data-closed:duration-(--duration-exit)",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            render={
              <Button
                variant="ghost"
                className="absolute top-2 right-2"
                size="icon-sm"
              />
            }
          >
            <XIcon
            />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "-mx-5 -mb-5 mt-1 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/60 p-4 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>
          Close
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "font-heading text-base leading-snug font-semibold tracking-tight text-balance",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
