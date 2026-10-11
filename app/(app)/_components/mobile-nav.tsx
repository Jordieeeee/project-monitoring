"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Menu, X } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

/** Modal sidebar below lg; Base UI owns focus, dismissal and scroll locking. */
export function MobileNav({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const search = useSearchParams().toString();

  // Close only after navigation succeeds, so cancelled unsaved edits keep the menu.
  useEffect(() => { setOpen(false); }, [pathname, search]);

  // A drawer open while resizing must not leave the desktop page modal or locked.
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger aria-label="Open sidebar" className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-muted focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <Menu aria-hidden="true" className="size-5" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Popup
          className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[calc(100vw-2rem)] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground shadow-xl outline-none"
          onClick={(event) => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            const anchor = event.target instanceof Element ? event.target.closest("a") : null;
            if (!anchor || anchor.target === "_blank") return;
            const destination = new URL(anchor.href, window.location.href);
            // Selecting the current page has no route change to dismiss the drawer.
            if (destination.origin === window.location.origin && destination.pathname === pathname && destination.searchParams.toString() === search) setOpen(false);
          }}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-sidebar-border px-5 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <Dialog.Title className="text-sm font-semibold">Navigation</Dialog.Title>
            <Dialog.Close aria-label="Close sidebar" className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-sidebar-accent focus-visible:outline-3 focus-visible:outline-sidebar-ring">
              <X aria-hidden="true" className="size-5" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
