"use client";

import { Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const DEBOUNCE_MS = 300;

/**
 * Search-as-you-type for a list screen (generalised from the old account
 * search, 2026-11-19, so Projects and User accounts behave identically).
 *
 * - A soft `router.replace`, so only the page segment re-renders and Back
 *   leaves the screen instead of replaying each keystroke.
 * - `useTransition` keeps the current results on screen until the new ones
 *   arrive, so the empty state never flashes between keystrokes.
 * - Still a real GET form: without JavaScript, Enter submits to the same URL,
 *   carrying the other parameters in hidden fields.
 */
export function LiveSearch({
	path,
	q,
	keep = {},
	label,
	placeholder,
	className,
}: {
	path: string;
	q: string;
	/** Other query parameters to carry, such as the active sort or filter. */
	keep?: Record<string, string | undefined>;
	label: string;
	placeholder: string;
	className?: string;
}) {
	const router = useRouter();
	const [pending, startTransition] = useTransition();
	const [value, setValue] = useState(q);
	const [sent, setSent] = useState(q);
	const [seenQ, setSeenQ] = useState(q);

	// Back/forward changed the URL under us: show what is actually applied.
	if (q !== seenQ) {
		setSeenQ(q);
		if (q !== sent) setValue(q);
	}

	function navigate(next: string) {
		const params = new URLSearchParams();
		for (const [key, val] of Object.entries(keep)) if (val) params.set(key, val);
		const term = next.trim();
		if (term) params.set("q", term);
		setSent(term);
		const query = params.toString();
		startTransition(() => router.replace(query ? `${path}?${query}` : path, { scroll: false }));
	}

	useEffect(() => {
		if (value.trim() === q.trim()) return;
		const timer = setTimeout(() => navigate(value), DEBOUNCE_MS);
		return () => clearTimeout(timer);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [value]);

	return (
		<form
			action={path}
			method="get"
			role="search"
			className={cn("relative", className)}
			onSubmit={(event) => {
				event.preventDefault();
				navigate(value);
			}}
		>
			{Object.entries(keep).map(([key, val]) => val ? <input key={key} type="hidden" name={key} value={val} /> : null)}
			<label htmlFor={`${path}-search`} className="sr-only">{label}</label>
			<Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
			<Input
				id={`${path}-search`}
				name="q"
				type="search"
				value={value}
				onChange={(event) => setValue(event.target.value)}
				placeholder={placeholder}
				autoCapitalize="none"
				autoCorrect="off"
				spellCheck={false}
				maxLength={180}
				aria-busy={pending}
				className="h-10 pr-10 pl-9 [&::-webkit-search-cancel-button]:hidden"
			/>
			{value && (
				<button
					type="button"
					onClick={() => { setValue(""); navigate(""); }}
					className="absolute top-1/2 right-1 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-3 focus-visible:outline-ring"
				>
					<X aria-hidden="true" className="size-4" />
					<span className="sr-only">Clear search</span>
				</button>
			)}
			<span role="status" aria-live="polite" className="sr-only">{pending ? "Searching" : ""}</span>
		</form>
	);
}
