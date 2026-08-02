"use server";

import "server-only";

import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

/**
 * Ends the Supabase session and returns to the login screen. No authorization
 * check: signing yourself out is always permitted, and an unauthenticated
 * caller is already where this leaves them.
 */
export async function signOut(): Promise<void> {
	const supabase = await createClient();
	await supabase.auth.signOut();
	redirect("/login");
}
