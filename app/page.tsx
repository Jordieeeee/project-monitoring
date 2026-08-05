import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

/**
 * The root route is a doorway, not a page.
 *
 * There is no public content in this system — every screen is either the
 * sign-in form or a record that requires an account — so `/` has nothing of
 * its own to say. It used to render a small landing page, which only a
 * SIGNED-IN user ever saw (the proxy already sends anonymous requests to
 * `/login`), and which duplicated what the sign-in screen now says on its own
 * institutional panel. Typing the bare origin should simply put you where you
 * belong.
 *
 * Where that is depends on who is asking:
 *
 *  - Not signed in  → `/login`. This is the case the proxy already covers; it
 *    is repeated here so the rule survives any future change to the proxy's
 *    matcher rather than depending on it.
 *  - Signed in      → `/dashboard`, NOT `/login`. Showing a sign-in form to
 *    someone who is already authenticated reads as "your session died" and
 *    invites them to type credentials they do not need to type.
 *
 * No loop is possible: a session whose Supabase user has no `users` row is
 * bounced from `/dashboard` back to `/login` by `getCurrentUser()`, and
 * `/login` is outside this route.
 *
 * `redirect()` throws, so nothing after it runs and this component never
 * renders anything.
 */
export default async function Home() {
	const supabase = await createClient();
	const {
		data: { user },
	} = await supabase.auth.getUser();

	redirect(user ? "/dashboard" : "/login");
}
