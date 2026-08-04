import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { isInlineSafe } from "@/lib/attachments";

/**
 * The private attachments bucket.
 *
 * WHY A SECRET KEY LIVES HERE. This is the second privileged credential in the
 * project, and it exists for exactly the reason the first one does. Prisma
 * connects as `postgres` and bypasses RLS because authorization is decided in
 * server code (CLAUDE.md §7.1b), and RLS is enabled with zero policies so the
 * publishable key can reach nothing. Storage is set up identically: the bucket
 * is private, `storage.objects` carries no policy, and every object is reached
 * only through this module — after the caller has been authorized against the
 * parent report. The alternative, uploading with the user's own session, would
 * require storage policies that re-derive report ownership in SQL: a second,
 * divergent copy of the rules in `lookups.ts`. One authorization model is worth
 * more than one fewer secret.
 *
 * The key is read at call time, never at import time, so a missing key is a
 * clear runtime error on the upload path rather than a crash on boot. It is
 * `server-only` and never crosses to the client.
 */

export const ATTACHMENTS_BUCKET = "report-attachments";

/**
 * 60 seconds.
 *
 * The URL is minted by `app/attachments/[id]/route.ts` at click time and handed
 * straight back as a 302, so the browser follows it in milliseconds. A minute
 * is enough for a slow connection to start the transfer and short enough that a
 * URL captured from browser history, a corporate proxy log or an over-the-
 * shoulder screenshot is dead before it can be used. It is not a share link and
 * must never be treated as one.
 */
export const SIGNED_URL_TTL_SECONDS = 60;

/** Thrown when Storage itself fails. Never shown raw to a submitter. */
export class StorageError extends Error {}

function requireEnv(name: string, value: string | undefined): string {
	if (!value) {
		throw new StorageError(
			`${name} is not set. File attachments need the Supabase secret key and the "${ATTACHMENTS_BUCKET}" bucket — see CLAUDE.md §4.`,
		);
	}
	return value;
}

let cached: SupabaseClient | null = null;

function admin(): SupabaseClient {
	if (cached) return cached;

	const url = requireEnv(
		"NEXT_PUBLIC_SUPABASE_URL",
		process.env.NEXT_PUBLIC_SUPABASE_URL,
	);
	// New Supabase naming first, legacy service-role name as a fallback.
	const key = requireEnv(
		"SUPABASE_SECRET_KEY",
		process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY,
	);

	cached = createClient(url, key, {
		auth: { persistSession: false, autoRefreshToken: false },
	});
	return cached;
}

function bucket() {
	return admin().storage.from(ATTACHMENTS_BUCKET);
}

/**
 * Write one object. `upsert: false` so a path collision fails loudly instead of
 * overwriting evidence — the path carries a fresh UUID, so a collision would
 * mean something is badly wrong.
 *
 * `contentType` is the validated type from the allowlist, never the browser's
 * claim, so what Storage serves back is what this system admitted.
 */
export async function putObject(
	path: string,
	body: ArrayBuffer,
	contentType: string,
): Promise<void> {
	const { error } = await bucket().upload(path, body, {
		contentType,
		upsert: false,
	});
	if (error) throw new StorageError(error.message);
}

/**
 * Delete one object, best effort.
 *
 * Returns whether it went, and never throws: every caller is either cleaning up
 * after a failure or finishing a removal whose database side has already
 * committed. In both cases a leftover object is inert — the bucket is private,
 * and no URL is ever signed for a path with no row behind it — while a thrown
 * error here would turn a recoverable state into a broken one.
 */
export async function removeObject(path: string): Promise<boolean> {
	try {
		const { error } = await bucket().remove([path]);
		if (error) {
			console.error(
				`[attachments] orphaned storage object at ${path}: ${error.message}`,
			);
			return false;
		}
		return true;
	} catch (error) {
		console.error(`[attachments] orphaned storage object at ${path}`, error);
		return false;
	}
}

/**
 * A short-lived URL for one object.
 *
 * Callers must have authorized the caller against the parent report first —
 * this function checks nothing. PDFs and images are signed for inline viewing
 * so the General Manager can read the evidence without leaving the decision;
 * everything else is signed as a download under its sanitised filename.
 */
export async function signObject(
	path: string,
	mimeType: string,
	filename: string,
): Promise<string> {
	const { data, error } = await bucket().createSignedUrl(
		path,
		SIGNED_URL_TTL_SECONDS,
		isInlineSafe(mimeType) ? undefined : { download: filename },
	);
	if (error || !data?.signedUrl) {
		throw new StorageError(error?.message ?? "Could not sign the file URL.");
	}
	return data.signedUrl;
}
