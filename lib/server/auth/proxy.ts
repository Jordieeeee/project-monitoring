import { NextResponse, type NextRequest } from "next/server";

import { isInternalPersonnel } from "@/lib/internal-access";
import { isPublicPath } from "@/lib/password-reset";
import { prisma } from "@/lib/prisma";
import {
	SESSION_ENDED_PARAM,
	type SessionEndedReason,
} from "@/lib/session-boundary";

import { findSession, SESSION_COOKIE, sessionState } from "./session";

/**
 * The network boundary: every request outside the public sign-in screens needs
 * a live session belonging to an active TWD Admin or GM. It covers Server
 * Function POSTs, route handlers and RSC fetches as well as pages, because all
 * of them pass through here (`proxy.ts`'s matcher excludes only static assets).
 *
 * It is not the authorization. Every action and query calls `getCurrentUser()`
 * and checks again (CLAUDE.md §7.1). What this layer adds:
 *
 *  - An ended session is ended for real. Expired or idle sessions are deleted
 *    and the cookie cleared, so `/login` and the app never disagree about
 *    whether someone is signed in.
 *  - Deactivation takes effect on the next request. A session whose account is
 *    no longer ACTIVE has every session of that account deleted.
 *
 * 🟡 A DATABASE FAILURE FAILS OPEN, as before: the request continues and
 * `getCurrentUser()` decides, which also needs the database and so refuses.
 * Failing closed here would sign the whole office out over a connection blip.
 */
export async function guardRequest(request: NextRequest): Promise<NextResponse> {
	if (isPublicPath(request.nextUrl.pathname)) return NextResponse.next();

	const token = request.cookies.get(SESSION_COOKIE)?.value;
	if (!token) return toLogin(request, null);

	let found;
	try {
		found = await findSession(token);
	} catch (error) {
		console.error("[proxy] session lookup failed; deferring to getCurrentUser()", error);
		return NextResponse.next();
	}

	if (!found) return toLogin(request, "expired");

	if (sessionState(found) !== "valid") {
		await prisma.userSession.deleteMany({ where: { id: found.id } }).catch(() => undefined);
		return toLogin(request, "expired");
	}

	if (found.user.status !== "ACTIVE" || !isInternalPersonnel(found.user)) {
		await prisma.userSession.deleteMany({ where: { userId: found.userId } }).catch(() => undefined);
		return toLogin(request, "inactive-account");
	}

	// Contained until a temporary password is replaced: every other route,
	// including Server Function POSTs to them, is sent to the one screen.
	if (found.user.mustChangePassword && request.nextUrl.pathname !== CHANGE_PASSWORD_PATH) {
		const url = request.nextUrl.clone();
		url.pathname = CHANGE_PASSWORD_PATH;
		url.search = "";
		return NextResponse.redirect(url);
	}

	return NextResponse.next();
}

export const CHANGE_PASSWORD_PATH = "/change-password";

function toLogin(request: NextRequest, reason: SessionEndedReason | null): NextResponse {
	const url = request.nextUrl.clone();
	url.pathname = "/login";
	url.search = "";
	if (reason) url.searchParams.set(SESSION_ENDED_PARAM, reason);
	const response = NextResponse.redirect(url);
	if (request.cookies.has(SESSION_COOKIE)) response.cookies.delete(SESSION_COOKIE);
	return response;
}
