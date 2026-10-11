import { NextResponse } from "next/server";

import { getAttachmentDownloadUrl } from "@/lib/server/attachments/queries";

/**
 * Open one attachment.
 *
 * A GET route rather than a Server Action so the link is an ordinary `<a>`:
 * keyboard-operable, middle-clickable, and openable in a new tab — which is how
 * the General Manager reads the evidence without losing their place in the
 * decision. No popup, no client-side URL handling.
 *
 * The signed URL is minted here, per request, after `getAttachmentDownloadUrl`
 * has authorized the caller against the parent report. It is handed straight
 * back as a redirect and never rendered into a page, so no storage location is
 * ever sitting in HTML waiting to be scraped. `no-store` keeps the redirect —
 * and therefore the signed URL inside it — out of every cache in the path.
 *
 * A refusal is a 404 whatever the reason: no such attachment, and an attachment
 * on a report outside the caller's scope, are indistinguishable to the caller.
 */
export async function GET(
	request: Request,
	{ params }: { params: Promise<{ id: string }> },
) {
	const { id } = await params;

	// Redirects to /login when there is no session (CLAUDE.md §7.1a is the
	// proxy; this is the real check).
	const target = await getAttachmentDownloadUrl(id);

	if (!target) {
		return new NextResponse("Not found", {
			status: 404,
			headers: { "Cache-Control": "no-store" },
		});
	}

	return NextResponse.redirect(new URL(target.url, request.url), {
		status: 302,
		headers: { "Cache-Control": "no-store" },
	});
}
