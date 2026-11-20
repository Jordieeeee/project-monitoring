import { getCurrentUser } from "@/lib/auth";
import { uploadDocument } from "@/lib/server/documents/actions";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments";
import { EMPTY_ACTION_STATE } from "@/lib/types/forms";

/** The file plus generous room for the multipart boundaries and the other fields. */
const MAX_BODY_BYTES = MAX_ATTACHMENT_BYTES + 1024 * 1024;

export const runtime = "nodejs";

/**
 * One file into one project, for the upload tray (2026-11-19).
 *
 * WHY A ROUTE AND NOT THE SERVER ACTION ALONE: a Server Action is sent with
 * `fetch`, which reports no upload progress, and a 20 MB file over the office
 * network is long enough that a bar which does not move reads as a hang. The
 * tray sends with XMLHttpRequest, whose `upload.onprogress` is real.
 *
 * Everything that decides anything is still `uploadDocument`: role check,
 * size and type inspection, malware scan, idempotent operation id, audit row.
 * This handler adds only the two checks a Server Action gets for free:
 *  - an authenticated caller (`getCurrentUser()`, which also enforces a
 *    pending password change), and
 *  - a same-origin request, because cookies ride on a cross-site form POST
 *    and route handlers, unlike Server Actions, do not compare Origin to Host.
 */
export async function POST(request: Request) {
	await getCurrentUser();
	const origin = request.headers.get("origin");
	const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
	if (!origin || !host || originHost(origin) !== host) {
		return Response.json({ ok: false, formError: "This upload did not come from this site." }, { status: 403 });
	}
	// An oversized body is cut off by the proxy before it gets here, and the
	// parse below would then report "incomplete", which tells someone with a
	// 25 MB file to try again. Say what is actually wrong.
	if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
		return Response.json({ ok: false, formError: "This file is larger than 20 MB. Reduce its size, or split it, and upload again." }, { status: 413 });
	}
	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return Response.json({ ok: false, formError: "The upload was incomplete. Try again." }, { status: 400 });
	}
	const result = await uploadDocument(EMPTY_ACTION_STATE, form);
	return Response.json(result, { status: 200, headers: { "Cache-Control": "no-store" } });
}

/** The Origin header's host, or null for "null" and anything else unparsable (which `new URL` throws on). */
function originHost(origin: string): string | null {
	try {
		return new URL(origin).host;
	} catch {
		return null;
	}
}
