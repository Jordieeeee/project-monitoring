"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { formSnapshot } from "@/lib/form-snapshot";

/**
 * Protect marked editors (`form[data-track-changes]`) during link navigation
 * and browser refresh/close.
 *
 * In-app links are confirmed in the product's own dialog, never
 * `window.confirm()` (2026-11-19): the native box read "localhost:3000 says",
 * could not name what would be lost, and put "OK" — the destructive choice —
 * in the primary position. Refresh, close and typed URLs still get the
 * browser's own prompt, because `beforeunload` is the only hook there and
 * browsers deliberately forbid styling it.
 */
export function UnsavedChangesGuard() {
	const router = useRouter();
	const [pending, setPending] = useState<{ href: string; sections: string[] } | null>(null);
	// Set while a confirmed navigation is underway so the guard lets it through.
	const leaving = useRef(false);
	const keepEditing = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		const baselines = new Map<HTMLFormElement, string>();
		const signature = (form: HTMLFormElement) => formSnapshot(new FormData(form));
		const register = () => {
			for (const form of baselines.keys()) if (!form.isConnected) baselines.delete(form);
			document.querySelectorAll<HTMLFormElement>("form[data-track-changes]").forEach((form) => {
				if (!baselines.has(form)) baselines.set(form, signature(form));
			});
		};
		const dirtyForms = () =>
			[...baselines].filter(([form, initial]) => form.isConnected && signature(form) !== initial).map(([form]) => form);
		const saved = (event: Event) => {
			const form = event.target;
			if (form instanceof HTMLFormElement && baselines.has(form)) baselines.set(form, signature(form));
		};
		const click = (event: MouseEvent) => {
			if (leaving.current) return;
			if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			const anchor = event.target instanceof Element ? event.target.closest("a") : null;
			if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
			const url = new URL(anchor.href, location.href);
			if (url.searchParams.get("download") === "1" || (url.pathname === location.pathname && url.search === location.search && url.hash)) return;
			const dirty = dirtyForms();
			if (dirty.length === 0) return;
			event.preventDefault();
			event.stopPropagation();
			setPending({ href: url.href, sections: [...new Set(dirty.map(sectionName).filter((name): name is string => !!name))] });
		};
		const unload = (event: BeforeUnloadEvent) => {
			if (!leaving.current && dirtyForms().length > 0) event.preventDefault();
		};
		register();
		const observer = new MutationObserver(register);
		observer.observe(document.body, { childList: true, subtree: true });
		document.addEventListener("click", click, true);
		document.addEventListener("twd:form-saved", saved);
		window.addEventListener("beforeunload", unload);
		return () => {
			observer.disconnect();
			document.removeEventListener("click", click, true);
			document.removeEventListener("twd:form-saved", saved);
			window.removeEventListener("beforeunload", unload);
		};
	}, []);

	function leave() {
		if (!pending) return;
		const url = new URL(pending.href);
		leaving.current = true;
		setPending(null);
		if (url.origin === location.origin) {
			router.push(url.pathname + url.search + url.hash);
			// A client navigation keeps this component mounted; re-arm the guard
			// once the new route has had a chance to render its own forms.
			window.setTimeout(() => { leaving.current = false; }, 1000);
		} else {
			location.assign(url.href);
		}
	}

	const sections = pending?.sections ?? [];
	return (
		<Dialog open={pending !== null} onOpenChange={(open) => { if (!open) setPending(null); }}>
			{/* Focus lands on the safe choice: Enter right after the dialog opens must not discard work. */}
			<DialogContent className="sm:max-w-md" initialFocus={keepEditing}>
				<DialogHeader>
					<DialogTitle>Leave without saving?</DialogTitle>
					<DialogDescription>
						{sections.length > 0
							? <>Your changes to <span className="font-medium text-foreground">{listOf(sections)}</span> have not been saved. If you leave this page now, they will be lost.</>
							: "You have changes on this page that have not been saved. If you leave now, they will be lost."}
					</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<DialogClose render={<Button ref={keepEditing} variant="outline" />}>Keep editing</DialogClose>
					<Button variant="destructive" onClick={leave}>Discard and leave</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** The heading of the card or section a form sits in, e.g. "Description". */
function sectionName(form: HTMLFormElement): string | null {
	const container = form.closest("[data-slot=card], section");
	const heading = container?.querySelector("[data-slot=card-title], h2, h3");
	const text = heading?.textContent?.trim();
	return text ? text : null;
}

function listOf(items: string[]): string {
	if (items.length <= 1) return items[0] ?? "";
	return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
