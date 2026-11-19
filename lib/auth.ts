import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";

import { isInternalPersonnel } from "./internal-access";
import {
  findSession,
  SESSION_COOKIE,
  sessionState,
  shouldTouch,
  touchSession,
} from "./server/auth/session";

/**
 * The signed-in session and account for this request, or null. Never
 * redirects, so public pages (`/`) can ask "is anyone signed in?".
 *
 * A session counts only while it is unexpired, recently used, and belongs to an
 * ACTIVE TWD Admin or GM. The proxy makes the same decision one layer earlier
 * and also clears the cookie; this check stays because the proxy is a network
 * boundary and never the authorization (CLAUDE.md §7.1).
 */
export const currentSession = cache(async () => {
  const found = await findSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!found) return null;
  const now = new Date();
  if (sessionState(found, now) !== "valid") return null;
  if (found.user.status !== "ACTIVE" || !isInternalPersonnel(found.user)) return null;
  // Idle timeout is measured from lastSeenAt; a failed write only shortens the session.
  if (shouldTouch(found.lastSeenAt, now)) await touchSession(found.id, now).catch(() => undefined);
  return { sessionId: found.id, user: found.user };
});

export const getCurrentUser = cache(async () => {
  const current = await currentSession();
  if (!current) redirect("/login");
  // A password an administrator chose must be replaced before anything else.
  if (current.user.mustChangePassword) redirect("/change-password");
  return current.user;
});
