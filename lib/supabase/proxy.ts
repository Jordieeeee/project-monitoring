import { isInternalPersonnel } from '@/lib/internal-access'
import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

import {
  ACCESS_COOKIE_NAME,
  confinementPathFor,
  flowFromCookie,
  isConfinedPath,
  isPublicPath,
} from '@/lib/password-reset'
import { prisma } from '@/lib/prisma'
import {
  SESSION_ENDED_PARAM,
  type SessionEndedReason,
} from '@/lib/session-boundary'

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  // With Fluid compute, don't put this client in a global environment
  // variable. Always create a new one on each request.
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
          Object.entries(headers).forEach(([key, value]) =>
            supabaseResponse.headers.set(key, value)
          )
        },
      },
    }
  )

  // Do not run code between createServerClient and
  // supabase.auth.getClaims(). A simple mistake could make it very hard to debug
  // issues with users being randomly logged out.

  // IMPORTANT: If you remove getClaims() and you use server-side rendering
  // with the Supabase client, your users may be randomly logged out.
  const { data } = await supabase.auth.getClaims()

  const user = data?.claims
  const pathname = request.nextUrl.pathname

  /*
    🔴 CONTAINMENT — CHECKED FIRST, BEFORE THE SIGNED-IN CHECK.

    Redeeming a password link produces a REAL Supabase session. Without this
    block, someone half-way through a reset — password not yet changed — could
    type /dashboard and be let straight into the record, because as far as the
    check below is concerned they are simply signed in. That is the whole of
    the containment requirement, and it has to run before the `!user` branch or
    a contained session falls through it untouched.

    🔴 ONE FUNCTION, TWO FLOW TYPES, AND THE TYPE IS LOAD-BEARING.

    There are now two kinds of restricted session — a password RECOVERY and an
    account INVITE — and the cookie carries WHICH ONE it is rather than merely
    existing. Each is confined to its own path and to no other: a recovery
    session asking for /set-password is bounced to /reset-password, and an
    invite session asking for /reset-password is bounced to /set-password.

    That asymmetry is not decoration. The two flows complete differently — an
    invite additionally flips the account out of PENDING_ACTIVATION — so a
    session redeemed as one and completed as the other would leave a person
    with a working password on an account this same proxy then refuses to
    admit, with nothing anywhere to explain why. The completion action makes
    the same check on the same cookie; this is the routing half of it.

    A cookie holding an unrecognised value is treated as no cookie at all
    rather than as a wildcard: `flowFromCookie` returns null and the request
    falls through to the ordinary checks below.

    The marker is a cookie, not a claim on the JWT. GoTrue issues an ordinary
    session for both exchanges and does not stamp it with anything this layer
    could read, so inventing a claim would be reading something that is not
    there. The cookie is `httpOnly`, so page script can neither clear it nor
    rewrite the flow; see `ACCESS_COOKIE_NAME` in `lib/password-reset.ts` for
    why this is containment rather than a privilege boundary.

    ORDER WITHIN THIS BLOCK MATTERS TOO. It tests `isConfinedPath`, not
    `isPublicPath`, so a contained session is bounced off /login as well as off
    /dashboard: /login is public, but sending someone mid-reset to a sign-in
    form — with credentials that are about to stop working — is how a person
    ends up locked out believing the system is broken.

    🟢 VERIFIED AGAINST THE MATCHER RATHER THAN ASSUMED. `proxy.ts`'s config
    excludes only `_next/static`, `_next/image`, `favicon.ico` and image
    extensions, so /dashboard, /projects, /reports, /review, /users and / all
    reach this function. None of them is exempt, which is what makes this
    redirect actually cover them.
  */
  const confinedFlow = flowFromCookie(request.cookies.get(ACCESS_COOKIE_NAME)?.value)
  if (confinedFlow && !isConfinedPath(pathname, confinedFlow)) {
    const url = request.nextUrl.clone()
    url.pathname = confinementPathFor(confinedFlow)
    // The token has already been spent by the time this cookie exists, so the
    // query string is dropped rather than carried — a stale `token_hash` left
    // in the address bar would only produce a second, failing exchange.
    url.search = ''
    return NextResponse.redirect(url)
  }

  /*
    The password screens join /login and /auth as public. /reset-password and
    /set-password must be reachable WITHOUT a session — that is the state an
    emailed link arrives in — and their `/done` children must be reachable
    after one, because the global sign-out that precedes them has just revoked
    every token on the account. `isPublicPath` matches by prefix, so each
    covers both.
  */
  if (!user && !isPublicPath(pathname)) {
    // no user, potentially respond by redirecting the user to the login page
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  /*
    ══════════════════════════════════════════════════════════════════════════
    🔴 THE ACCOUNT-STATE BOUNDARY. TWO CHECKS, ON EVERY AUTHENTICATED REQUEST.
    ══════════════════════════════════════════════════════════════════════════

    These are the checks that make user provisioning safe, and they are here
    rather than in `getCurrentUser()` because they must hold for requests that
    never reach a page: a Server Function POST, a route handler, an RSC payload
    fetch. Next's own documentation is explicit that Server Functions are
    handled as POSTs to the route they live on, so a proxy that covers the
    route covers its actions too.

    NO PROFILE ROW → the session belongs to an `auth.users` record this system
      knows nothing about. That is exactly the orphan a failed provisioning
      dual-write leaves behind (see §6.3 of the brief and the compensating
      delete in `lib/server/users/actions.ts`). The compensating delete is the
      tidy-up; THIS is the containment, and it is the one that holds even when
      the tidy-up itself failed. An orphan can authenticate and has no role, so
      without this it would sit in a system that answers "who are you?" with
      an exception on every screen.

    STATUS NOT `ACTIVE` → deactivation takes effect within ONE request. Banning
      an account and revoking its sessions in Supabase is done on the write
      path, but a JWT already issued stays cryptographically valid until it
      expires; if revocation were missed or raced, this is what stops the
      holder using it. It also covers `PENDING_ACTIVATION`: an invitee who
      somehow reaches the app with a session before setting a password has an
      account that is not yet an account.

    BOTH SIGN OUT GLOBALLY rather than merely redirecting. A bare redirect to
    /login with the session cookie intact produces the worst failure mode in
    this whole module: /login sees a valid session, the app sees a dead
    account, and the person watches the browser bounce between them forever.
    Killing the refresh token ends it, and for a deactivated account killing
    every OTHER session is the point of deactivating it.

    🟡 THE COST, STATED. This adds one indexed primary-key lookup per
    authenticated request. Next 16 runs the proxy on the Node.js runtime
    (verified in `node_modules/next/dist/docs/.../proxy.md`: "Proxy defaults to
    using the Node.js runtime"), so Prisma runs here at all — on Next 15 and
    earlier this was not possible and the check would have had to live
    somewhere weaker. Next's guidance is that the proxy is for optimistic
    checks and not for slow data fetching, and that guidance is respected in
    spirit: this is one narrow `select` on a primary key, not a data load, and
    CLAUDE.md §7.1 still stands — every action and query re-checks for itself
    and this layer is never the authorization.

    A DATABASE FAILURE FAILS OPEN, deliberately. If the lookup throws, the
    request proceeds and `getCurrentUser()` — which makes the same check one
    layer down — decides. The alternative is that a transient connection blip
    signs the entire District out of a system they are in the middle of using,
    which trades a small, already-covered risk for a large certain one.
  */
  if (user?.sub && !isPublicPath(pathname)) {
    let profile: { status: string; role: string; org: { type: string } } | null = null
    let lookupFailed = false
    try {
      profile = await prisma.user.findUnique({
        where: { id: user.sub },
        select: { status: true, role: true, org: { select: { type: true } } },
      })
    } catch (error) {
      lookupFailed = true
      console.error(
        '[proxy] could not read the profile row for the current session; falling through to getCurrentUser()',
        error
      )
    }

    if (!lookupFailed && (!profile || profile.status !== 'ACTIVE' || !isInternalPersonnel(profile))) {
      const reason: SessionEndedReason = profile
        ? 'inactive-account'
        : 'unknown-account'

      // Global, not local. A deactivated account's other sessions are the ones
      // that matter, and an orphaned auth user should hold no session anywhere.
      try {
        await supabase.auth.signOut({ scope: 'global' })
      } catch (error) {
        console.error('[proxy] global sign-out failed for a blocked session', error)
      }

      const url = request.nextUrl.clone()
      url.pathname = '/login'
      url.search = ''
      url.searchParams.set(SESSION_ENDED_PARAM, reason)

      const redirect = NextResponse.redirect(url)
      // Carry the cleared auth cookies onto the redirect. Without this the
      // sign-out's `Set-Cookie` headers are dropped and the next request
      // arrives with the same session, straight back into this branch.
      supabaseResponse.cookies.getAll().forEach((cookie) => {
        redirect.cookies.set(cookie)
      })
      return redirect
    }
  }

  // IMPORTANT: You *must* return the supabaseResponse object as it is. If you're
  // creating a new response object with NextResponse.next() make sure to:
  // 1. Pass the request in it, like so:
  //    const myNewResponse = NextResponse.next({ request })
  // 2. Copy over the cookies, like so:
  //    myNewResponse.cookies.setAll(supabaseResponse.cookies.getAll())
  // 3. Change the myNewResponse object to fit your needs, but avoid changing
  //    the cookies!
  // 4. Finally:
  //    return myNewResponse
  // If this is not done, you may be causing the browser and server to go out
  // of sync and terminate the user's session prematurely!

  return supabaseResponse
}
