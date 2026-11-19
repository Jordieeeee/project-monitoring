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
 * After `getAttachmentDownloadUrl` has authorized the caller against the
 * parent report, this redirects to the repository copy of the file on the
 * office server, which runs its own authorization, checksum and audit. No
 * storage location is ever rendered into a page.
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

	if ("notLocal" in target) {
		return new NextResponse(
			"This historical file has not been moved to the office server yet. Ask the administrator to run the repository copy.",
			{ status: 503, headers: { "Cache-Control": "no-store" } },
		);
	}

	return NextResponse.redirect(new URL(target.url, request.url), {
		status: 302,
		headers: { "Cache-Control": "no-store" },
	});
}
