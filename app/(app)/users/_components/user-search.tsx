"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Search the account register without reloading the page.
 *
 * ── WHAT CHANGED AND WHY ──────────────────────────────────────────────────
 * This was a plain `<form method="get">`, which is a DOCUMENT navigation: the
 * browser tears down and rebuilds the whole app — header band, navigation,
 * theme bootstrap, footer — to change one table. On a phone that is a visible
 * white flash and a lost scroll position for a keystroke's worth of intent.
 *
 * `router.replace` performs a Next soft navigation instead. Only the `/users`
 * route segment re-renders on the server; the shell is a layout above it and is
 * not re-run, so the header, the nav and the theme survive untouched and the
 * table is the only thing that swaps. The filter chips beside this box were
 * already soft — they are `<Link>`s — so this closes the one control that was
 * not.
 *
 * 🔴 `replace`, NOT `push`. Typing six characters with `push` would put six
 * entries in the history stack, and Back would then walk the user backwards
 * through their own typing one letter at a time instead of leaving the screen.
 *
 * 🔴 IT IS STILL A REAL `<form>` WITH A REAL `action`. Without JavaScript —
 * or before hydration, which on a District desktop over a slow link is a real
 * window — submitting still works as an ordinary GET and lands on the same URL.
 * The `onSubmit` handler only takes over once there is a client to take over
 * with. The search is a URL either way, so a filtered register stays something
 * an administrator can send to somebody.
 *
 * ── WHY THE OLD LIST STAYS ON SCREEN WHILE THE NEW ONE LOADS ──────────────
 * `useTransition` marks the navigation non-urgent, so React keeps the current
 * table rendered until the server has the replacement. Without it the list
 * would blank between keystrokes and the empty state would flash on the way to
 * a result — which reads as "no matches" for a moment on every single search.
 * The pending signal goes on THIS control, where the eye already is.
 */

/** Long enough not to fire per keystroke, short enough to feel immediate. */
const DEBOUNCE_MS = 300;

export function UserSearch({
	view,
	q,
	role,
	status,
}: {
	q: string;
	view: string;
	/** Carried so searching does not silently discard the reader's filter. */
	role: string;
	status: string;
}) {
	const router = useRouter();
	const [pending, startTransition] = useTransition();

	const [value, setValue] = useState(q);

	/*
	  The last value THIS component put in the URL. It is what lets the sync
	  below tell "the server answered my own navigation" from "the user pressed
	  Back" — the first must not touch the input (it would fight the caret), the
	  second must reset it (or the box shows a term that is no longer applied).

	  🔴 STATE, NOT A REF, and the distinction is not pedantry: a ref may not be
	  READ during render (React makes no guarantee about its value under
	  concurrent rendering, and `react-hooks/refs` rejects it). The comparison
	  below happens during render, so the value it compares against has to be
	  state.
	*/
	const [sent, setSent] = useState(q);
	const [seenQ, setSeenQ] = useState(q);

	if (q !== seenQ) {
		// Adjusting state during render, which is React's documented pattern for
		// reacting to a changed prop — not an effect, which would render the
		// stale value once first and trip `react-hooks/set-state-in-effect`.
		setSeenQ(q);
		if (q !== sent) setValue(q);
	}

	function navigate(next: string) {
		const params = new URLSearchParams();
		if (view === "historical") params.set("view", "historical");
		if (role !== "ALL") params.set("role", role);
		if (status !== "ALL") params.set("status", status);
		const term = next.trim();
		if (term) params.set("q", term);

		setSent(term);
		const query = params.toString();

		startTransition(() => {
			// `scroll: false` — the reader is looking at a table that is about to
			// change under them. Yanking them to the top of the page as well
			// would lose their place for no reason.
			router.replace(query ? `/users?${query}` : "/users", { scroll: false });
		});
	}

	/*
	  Debounced search-as-you-type. The timer lives in an effect because it is a
	  genuine subscription to the passage of time, and it is cleared on every
	  change, so only a pause in typing reaches the server. The guard skips the
	  navigation when the box already agrees with the URL — which is the case on
	  first mount, and after the Back-button sync above.
	*/
	useEffect(() => {
		if (value.trim() === (q ?? "").trim()) return;
		const timer = setTimeout(() => navigate(value), DEBOUNCE_MS);
		return () => clearTimeout(timer);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [value]);

	return (
		<form
			action="/users"
			method="get"
			role="search"
			className="flex items-center gap-2"
			onSubmit={(event) => {
				// Enter should search NOW rather than waiting out the debounce.
				event.preventDefault();
				navigate(value);
			}}
		>
			{/*
			  The no-JavaScript path still needs the current filter, and a hidden
			  field is the only way a GET form can carry it.
			*/}
			{view === "historical" && <input type="hidden" name="view" value={view} />}
			{role !== "ALL" && <input type="hidden" name="role" value={role} />}
			{status !== "ALL" && <input type="hidden" name="status" value={status} />}

			<label htmlFor="user-search" className="sr-only">
				Search accounts by name or email address
			</label>
			<Input
				id="user-search"
				name="q"
				type="search"
				value={value}
				onChange={(event) => setValue(event.target.value)}
				placeholder="Search name or email"
				autoCapitalize="none"
				autoCorrect="off"
				spellCheck={false}
				className="h-9 sm:w-56"
			/>

			{/*
			  Kept, and not reduced to decoration. It is the submit control for the
			  no-JavaScript path, it is what a screen-reader user reaches after the
			  field, and on touch it is the affordance that says the box does
			  something. With JavaScript it just skips the debounce.
			*/}
			{/*
			  🔴 NOT DISABLED WHILE PENDING, unlike the submit button on every
			  other form in this product. Those guard a mutation, where a double
			  submit is the thing to prevent. This one guards a read that is
			  already debounced and idempotent — and disabling it would remove the
			  form's only enabled submit control, which is what several browsers
			  use to decide whether Enter in a text field submits at all. Pressing
			  Enter must never stop working mid-search. `aria-busy` carries the
			  state instead.
			*/}
			<Button
				type="submit"
				variant="outline"
				size="sm"
				className="h-9"
				aria-busy={pending}
			>
				{pending ? "Searching…" : "Search"}
			</Button>

			{/*
			  The result count is announced by the table's own caption on the way
			  in; this says only that a search is in flight, and only when it is.
			  A live region rather than a spinner, because the thing that changed
			  is off-screen for a screen-reader user until it arrives.
			*/}
			<span role="status" aria-live="polite" className="sr-only">
				{pending ? "Searching accounts" : ""}
			</span>
		</form>
	);
}
