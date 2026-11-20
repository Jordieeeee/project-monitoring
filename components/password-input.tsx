"use client";

import { Eye, EyeOff } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * A password field with a reveal toggle.
 *
 * WHY IT EXISTS. Sign-in here is once a session on a shared government desktop
 * and, since the responsive pass, on a phone on a site — the two places a
 * mistyped password is most likely and least visible. NIST SP 800-63B is
 * explicit that verifiers SHOULD allow the secret to be displayed while being
 * entered; hiding it unconditionally makes people choose shorter passwords, not
 * safer ones.
 *
 * THE DETAILS THAT MAKE IT ACTUALLY WORK, each of which is a real failure mode:
 *
 *  - `type` flips on ONE element that is never remounted. Swapping between two
 *    inputs, or keying the element on `visible`, makes password managers lose
 *    the field and drops whatever was typed.
 *  - `autoComplete="current-password"` stays put in both states, so 1Password
 *    and the browser's own manager keep working while the text is revealed.
 *  - Focus and caret are restored to the input after the toggle. Otherwise the
 *    user reveals the password, then has to click back into the field and find
 *    their place — which is the whole reason they pressed it.
 *  - The button is `type="button"`. A bare <button> inside a <form> defaults to
 *    `submit`, so without this, revealing the password submits the form.
 *  - Edge and IE render their own reveal control on `input[type=password]`.
 *    `::-ms-reveal` is suppressed in `app/globals.css` so that browser does not
 *    show two eyes side by side.
 *  - `spellCheck`/`autoCorrect`/`autoCapitalize` are off, so revealing the text
 *    does not hand it to a spellchecker or capitalise its first letter.
 *  - State changes are announced to assistive technology through a live region:
 *    the icon swap is invisible to a screen reader, and the accessible name
 *    alone changes too quietly to be reliable.
 *
 * `aria-describedby` is forwarded because `Field` clones its single child to
 * attach hint and error ids; without it those ids would land on this wrapper
 * instead of on the control they describe.
 *
 * SHARED BY SIGN-IN AND PASSWORD RECOVERY, which is why it lives in
 * `components/` rather than under one route (CLAUDE.md §9: a component used by
 * two or more features moves here). The only thing that differs between those
 * uses is `autoComplete`, and it MATTERS: `current-password` tells a password
 * manager to offer the stored secret, `new-password` tells it to offer to
 * generate one and — on the confirm field — not to autofill the old value over
 * what was just typed. Getting this wrong is the difference between a manager
 * helping and a manager quietly refilling the field.
 */
export function PasswordInput({
	id,
	name = "password",
	value,
	onChange,
	invalid,
	required,
	autoFocus,
	autoComplete = "current-password",
	className,
	inputClassName,
	icon,
	onBlur,
	"aria-describedby": describedBy,
	visible: controlledVisible,
	onVisibleChange,
}: {
	id: string;
	name?: string;
	value: string;
	onChange: (value: string) => void;
	invalid?: boolean;
	required?: boolean;
	autoFocus?: boolean;
	autoComplete?: "current-password" | "new-password";
	className?: string;
	/** Classes for the <input> itself; `className` styles the wrapper. */
	inputClassName?: string;
	icon?: React.ReactNode;
	onBlur?: () => void;
	"aria-describedby"?: string;
	/** Optional control of the reveal, for a caller that fills the field itself (a generated password). */
	visible?: boolean;
	onVisibleChange?: (visible: boolean) => void;
}) {
	const [ownVisible, setOwnVisible] = useState(false);
	const visible = controlledVisible ?? ownVisible;
	const setVisible = (next: (current: boolean) => boolean) => {
		const value = next(visible);
		if (controlledVisible === undefined) setOwnVisible(value);
		onVisibleChange?.(value);
	};
	const inputRef = useRef<HTMLInputElement>(null);
	const statusId = useId();
	/** Caret to restore after a toggle; null means "this was not a toggle". */
	const pendingCaret = useRef<[number, number] | null>(null);

	/*
	  Restoring focus in a `requestAnimationFrame` from the click handler is a
	  race: rAF can fire before React has committed the new `type`, and changing
	  the type attribute then clears the selection again — the first version of
	  this component did exactly that and silently lost both focus and caret.
	  A layout effect keyed on `visible` runs AFTER the commit and before paint,
	  which is the only point where the input is guaranteed to exist in its new
	  state and nothing has been shown to the user yet.
	*/
	useLayoutEffect(() => {
		const caret = pendingCaret.current;
		pendingCaret.current = null;
		const element = inputRef.current;
		if (!caret || !element) return;

		element.focus();
		try {
			element.setSelectionRange(caret[0], caret[1]);
		} catch {
			// setSelectionRange is not supported on every input type in every
			// browser. Losing the caret position is a far smaller problem than
			// throwing out of an effect, so this is deliberately swallowed.
		}
	}, [visible]);

	function toggle() {
		const input = inputRef.current;
		pendingCaret.current = [
			input?.selectionStart ?? input?.value.length ?? 0,
			input?.selectionEnd ?? input?.value.length ?? 0,
		];
		setVisible((current) => !current);
	}

	return (
		<div className={cn("relative", className)}>
			{icon && (
				<div className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground [&_svg]:size-4.5">
					{icon}
				</div>
			)}
			<Input
				ref={inputRef}
				id={id}
				name={name}
				type={visible ? "text" : "password"}
				value={value}
				onChange={(event) => onChange(event.target.value)}
				onBlur={onBlur}
				autoComplete={autoComplete}
				autoCapitalize="none"
				autoCorrect="off"
				spellCheck={false}
				required={required}
				autoFocus={autoFocus}
				aria-invalid={invalid || undefined}
				aria-describedby={describedBy}
				// Room for the 44px control, so revealed text never runs under it.
				className={cn("h-11 pr-12", icon && "pl-10", inputClassName)}
			/>

			<button
				type="button"
				onClick={toggle}
				// The label carries the ACTION, which is what a screen reader user
				// needs to decide whether to press it.
				aria-label={visible ? "Hide password" : "Show password"}
				aria-pressed={visible}
				aria-controls={id}
				className={cn(
					"absolute top-1/2 right-1 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-md",
					"text-muted-foreground transition-colors duration-(--duration-fast)",
					"hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
				)}
			>
				{/*
				  Both glyphs are always rendered and cross-fade, so the swap reads
				  as one control changing state rather than an icon blinking. The
				  scale drops under reduced motion (globals.css); the fade stays.
				*/}
				<span aria-hidden="true" className="relative size-4.5">
					<Eye
						className={cn(
							"absolute inset-0 size-4.5 transition-[opacity,transform] duration-(--duration-enter) ease-(--ease-out)",
							visible ? "scale-75 opacity-0" : "scale-100 opacity-100",
						)}
					/>
					<EyeOff
						className={cn(
							"absolute inset-0 size-4.5 transition-[opacity,transform] duration-(--duration-enter) ease-(--ease-out)",
							visible ? "scale-100 opacity-100" : "scale-75 opacity-0",
						)}
					/>
				</span>
			</button>

			<span id={statusId} role="status" aria-live="polite" className="sr-only">
				{visible ? "Password is showing" : "Password is hidden"}
			</span>
		</div>
	);
}
