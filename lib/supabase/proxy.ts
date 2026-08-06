import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

import {
  isPublicPath,
  isRecoveryPath,
  RECOVERY_COOKIE_NAME,
  RECOVERY_PATH,
} from '@/lib/password-reset'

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
    🔴 RECOVERY CONTAINMENT — CHECKED FIRST, BEFORE THE SIGNED-IN CHECK.

    Redeeming a reset link produces a REAL Supabase session. Without this
    block, someone half-way through a reset — password not yet changed — could
    type /dashboard and be let straight into the record, because as far as the
    check below is concerned they are simply signed in. That is the whole of
    the recovery-containment requirement, and it has to run before the `!user`
    branch or a contained session falls through it untouched.

    The marker is the cookie set by `confirmRecoveryLink`, not a claim on the
    JWT. GoTrue issues an ordinary session for a recovery exchange and does not
    stamp it with anything this layer can rely on, so inventing a claim to read
    would be reading something that is not there. The cookie is `httpOnly`, so
    page script cannot clear it; see `RECOVERY_COOKIE_NAME` in
    `lib/password-reset.ts` for why this is containment rather than a privilege
    boundary, and what the residual risk is.

    ORDER WITHIN THIS BLOCK MATTERS TOO. It tests `isRecoveryPath`, not
    `isPublicPath`, so a contained session is bounced off /login as well as off
    /dashboard: /login is public, but sending someone mid-reset to a sign-in
    form — with credentials that are about to stop working — is how a person
    ends up locked out believing the system is broken.

    🟢 VERIFIED AGAINST THE MATCHER RATHER THAN ASSUMED. `proxy.ts`'s config
    excludes only `_next/static`, `_next/image`, `favicon.ico` and image
    extensions, so /dashboard, /projects, /reports, /review and / all reach
    this function. None of them is exempt, which is what makes this redirect
    actually cover them.
  */
  if (request.cookies.get(RECOVERY_COOKIE_NAME) && !isRecoveryPath(pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = RECOVERY_PATH
    // The token has already been spent by the time this cookie exists, so the
    // query string is dropped rather than carried — a stale `token_hash` left
    // in the address bar would only produce a second, failing exchange.
    url.search = ''
    return NextResponse.redirect(url)
  }

  /*
    The three recovery screens join /login and /auth as public. /reset-password
    must be reachable WITHOUT a session — that is the state the emailed link
    arrives in — and /reset-password/done must be reachable after one, because
    the global sign-out that precedes it has just revoked every token on the
    account. `isPublicPath` matches by prefix, so /reset-password covers both.
  */
  if (!user && !isPublicPath(pathname)) {
    // no user, potentially respond by redirecting the user to the login page
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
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