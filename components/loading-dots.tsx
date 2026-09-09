import { cn } from "@/lib/utils";

/**
 * Three dots, pulsing in sequence, for a control that is waiting on the
 * network.
 *
 * It lives in `components/` because two features use it — the sign-in button
 * and the sign-out confirmation — which is the same move `PasswordInput` and
 * `LinkButton` made when their second caller appeared.
 *
 * WHY THE SIGN-IN BUTTON NEEDED ONE. The button holds its pending state for
 * the whole operation, not just the authentication call — `handleLogin`
 * deliberately never clears `loading` on success, because what follows is a
 * server-rendered navigation to /dashboard that runs the portfolio queries
 * before it can paint, and that is the part the person actually waits on. So
 * the pending state can stand for several seconds. Static text held for
 * several seconds is indistinguishable from a page that has stopped
 * responding, which is the same argument that earned BrandedLoader's ring the
 * first loop in this product — see the amendment in CLAUDE.md §10. Sign-out
 * has the same shape: the action revokes the session globally and then
 * redirects, so the button waits on a round trip it cannot shorten.
 *
 * 🔴 COLOUR IS `currentColor`, NEVER A TOKEN. The dots inherit whatever the
 * control they sit in uses for its label, so on the primary button they are
 * `--primary-foreground` at the measured 9.95:1 / 9.04:1 (§10) and they stay
 * correct if this is ever dropped into a ghost or outline control. A token
 * here would be one more pair to re-measure per surface.
 *
 * 🔴 IT IS NOT THE ACCESSIBLE NAME. Three dots say nothing to a screen
 * reader, so every caller must keep real text alongside — `sr-only` is enough,
 * and `aria-hidden` here makes sure the dots are never announced as content.
 * The caller also owns `aria-busy`; a decoration must not claim to be status.
 *
 * REDUCED MOTION. `motion-safe:` gates the animation, so someone who has asked
 * for less movement gets three static dots — which is why callers show real
 * text under `motion-reduce:` instead of relying on this. Belt and braces: the
 * global block in `globals.css` would neutralise the animation anyway.
 */
export function LoadingDots({ className }: { className?: string }) {
	return (
		<span
			aria-hidden="true"
			className={cn("inline-flex items-center gap-1.5", className)}
		>
			{[0, 1, 2].map((index) => (
				<span
					key={index}
					className="size-1.5 rounded-full bg-current opacity-40 motion-safe:animate-[loading-dot_1.1s_ease-in-out_infinite]"
					/*
					  The stagger is a NEGATIVE delay, so all three are already part
					  way through the cycle on the first frame. A positive delay would
					  start the sequence with two dead dots, and the first 300ms of a
					  loading indicator is exactly when someone is deciding whether
					  anything happened at all.
					*/
					style={{ animationDelay: `${index * -0.16 + -0.32}s` }}
				/>
			))}
		</span>
	);
}
