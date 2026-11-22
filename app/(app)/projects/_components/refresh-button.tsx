"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

import { useNotify } from "@/components/toaster";
import { Button } from "@/components/ui/button";

/**
 * Re-reads the Projects grid from the server (2026-11-22, the user's call).
 *
 * `router.refresh()` re-renders the server components for the CURRENT URL, so
 * search, status tab, date range, page and an open drawer (`?project=`) all
 * survive. It is cheap (one SQL snapshot), and that is why it ends in a short
 * toast: the list usually answers in tens of milliseconds and nothing on
 * screen would otherwise say it happened. No spinning icon — the product has
 * exactly two looping animations (§10) and a refresh this fast does not earn a
 * third; the label says "Refreshing…" and the button is disabled instead.
 */
export function RefreshButton() {
	const router = useRouter();
	const notify = useNotify();
	const [pending, startTransition] = useTransition();
	// The toast waits for the refreshed list to be on screen: `router.refresh()`
	// returns at once, and the transition is what settles when it has landed.
	const requested = useRef(false);
	useEffect(() => {
		if (pending || !requested.current) return;
		requested.current = false;
		notify({ title: "Projects refreshed", timeout: 2500 });
	}, [pending, notify]);

	return (
		<Button
			type="button"
			variant="outline"
			disabled={pending}
			aria-busy={pending}
			onClick={() => {
				requested.current = true;
				startTransition(() => router.refresh());
			}}
		>
			<RefreshCw aria-hidden="true" />
			{pending ? "Refreshing…" : "Refresh"}
		</Button>
	);
}
