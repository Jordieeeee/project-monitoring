/**
 * The sign-in screen's background: plain paper with one soft light behind the
 * card, and nothing else.
 *
 * It replaces the blueprint grid and the line drawing of a water network
 * (2026-11-21, the user's call: "more minimal"). Those were decoration with
 * nothing to say on a screen whose job is one form; the single light is kept
 * because it is what lifts the card off the page without a border.
 *
 * Colour comes from tokens (globals.css, "Sign-in screen"), so both themes
 * follow. Decorative: `aria-hidden`, no pointer events.
 */
export function SigninBackdrop() {
	return (
		<div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
			<div className="signin-glow absolute inset-0" />
		</div>
	);
}
