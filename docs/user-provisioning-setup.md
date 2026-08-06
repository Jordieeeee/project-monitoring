# User provisioning — Supabase dashboard checklist

**Everything on this list is dashboard configuration, not code. None of it is
reproducible from this repository, and the module does not work without it.**

The password-recovery rollout already touched some of these settings. **The
Invite template did not benefit from any of it** — it is a separate template in
the Supabase dashboard, and fixing Reset Password did nothing to it.

Work through this in order. Items 1–3 are blocking: without them an invited
person cannot get into the system at all.

🟡 **The Resend sender domain in use right now (§2a) is a personal domain, for
testing only — decided 2026-08-06.** It works and it is legitimate to develop
against, but **do not let it reach a real TWD user.** An invitation from a
personal domain is indistinguishable, to the person receiving it, from the
phishing pattern the recovery flow's own design notes warn about (CLAUDE.md
§10, *Password recovery screens*) — an email asking someone to click a link and
set a password, from an address that names no institution. Before onboarding
anyone outside this testing loop, swap the Sender email in Supabase's SMTP
settings to an address on a domain TWD actually controls, per §2a below.

---

## 1. 🔴 Rewrite the Invite email template

**Authentication → Emails → Templates → Invite user**

Replace the body with a link built from the token hash:

```html
<h2>You have been invited</h2>
<p>
  Tanauan Water District has issued you an account for its project monitoring
  system. Follow the link below to choose your password.
</p>
<p>
  <a href="{{ .SiteURL }}/set-password?token_hash={{ .TokenHash }}&type=invite">
    Set your password
  </a>
</p>
<p>This link can only be used once.</p>
```

**Why this is not optional.** The default template uses `{{ .ConfirmationURL }}`,
which points at Supabase's own `/auth/v1/verify` endpoint. That endpoint
**consumes the one-time token server-side** the moment anything fetches the URL.
Microsoft 365 Safe Links — and the Google Workspace equivalent, both standard on
government and enterprise mail — pre-fetch every link in an inbound message
before the recipient sees it. So the scanner burns the token, and the person
clicking their own invitation is told, accurately and uselessly, that it has
already been used.

`/set-password` is built as an airlock precisely to survive this: it renders an
explanation and a **Continue** button, and spends the token only on a human
press. **That defence only works if the link points at us**, which is what
`{{ .TokenHash }}` achieves. This is the identical defect the Reset Password
template had, and it is worse here: a broken reset inconveniences someone who
already has an account and can request another; a broken invite locks a
newly-appointed officer out entirely, with no self-service way back in.

Check the same page's **Reset Password** template still reads:

```
{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&type=recovery
```

---

## 2. 🔴 Allowlist the `/set-password` redirect URL

**Authentication → URL Configuration → Redirect URLs**

Add both:

- `http://localhost:3000/set-password`
- `https://project-monitoring-drab.vercel.app/set-password`

`/reset-password` is presumably already there. **`/set-password` is a different
path and is not covered by it.**

**Supabase fails silently here.** When `redirectTo` is not on the allowlist it
falls back to the project's Site URL with no error and no warning — so the
invitee lands on the sign-in screen holding a token nothing will redeem, and
nothing anywhere reports a problem.

Confirm `NEXT_PUBLIC_SITE_URL` is set in the deployment environment (absolute
origin, no trailing slash). `inviteRedirectUrl()` throws rather than guessing if
it is missing, and it deliberately does not derive the origin from the `Host`
header — that header is attacker-controlled, and using it would let someone
point a new account's activation link at their own domain.

---

## 2a. 🔴 Resend's sandbox restriction — hit in production on 2026-08-06

**Confirmed on this project, from the raw auth logs** (the Supabase dashboard
UI truncates the message; `mcp__claude_ai_Supabase__get_logs` or the CLI does
not):

```
gomail: could not send email 1: 550 "You can only send testing emails to your
own email address (<account owner's email>). To send emails to other
recipients, please verify a domain at resend.com/domains, and change the
`from` address to an email using this domain."
```

**A newly created Resend account can only deliver to the email address the
Resend account itself was signed up with**, regardless of how correctly
Supabase's SMTP settings are filled in. This is not a Supabase-side
misconfiguration and no amount of retrying fixes it — every invitation to
anyone other than that one address returns this exact 550 until a domain is
verified.

**Fix, in order:**

1. **resend.com/domains → Add Domain.** A domain you (or TWD) control at the
   DNS level — this does not have to be `tanauanwd.gov.ph` to start, but it
   should be before this goes to real users, since District mail administrators
   are more likely to trust a link from their own domain.
2. Add the SPF/DKIM (and usually DMARC) records Resend gives you, at your DNS
   provider. Click **Verify** in Resend once added — propagation is minutes to
   low hours depending on the provider.
3. **Supabase → Settings → Auth → SMTP Settings → Sender email.** Change the
   `from` address to one on the newly verified domain (e.g.
   `noreply@yourdomain.tld`). The default sandbox sender (`onboarding@
   resend.dev` or similar) is exactly what triggers this restriction.
4. Save, then re-test against an address that is **not** the Resend account
   owner's own — that is the only way to prove the restriction is actually
   lifted, since the account owner's address was never blocked by it.

**Until this is done, invitations to anyone other than the Resend account
owner will fail with this exact error**, and `inviteUser` / `resendInvite`
(`lib/server/users/actions.ts`) now log the real reason to the server console
(`console.error("[users] Supabase refused an invitation/a resend", …)`) rather
than only showing the administrator a generic message — search the platform
logs for `[users]` first before pulling the Supabase dashboard's own logs.

---

## 3. 🔴 Configure custom SMTP

**Authentication → Emails → SMTP Settings**

**This is still not configured, and it is the single thing most likely to make
this module look broken in use.** Established from the auth logs on 2026-08-06,
not assumed: `/recover` returned **429 `over_email_send_rate_limit`** after two
sends, which is the built-in shared mailer's quota. That mailer sends a handful
of messages per hour from a shared domain that lands in spam, and Supabase
states it is not for production use.

An invitation in a spam folder does not merely inconvenience someone — it blocks
onboarding completely, because there is no other route into the system. **Do not
report user provisioning as working until this is done.**

Also worth knowing: Supabase rejects some domains outright with
`email_address_invalid` (it 400s on `@example.com`). The invite path surfaces
that as an ordinary send failure rather than a crash.

---

## 4. Confirm public signup is disabled

**Authentication → Sign In / Providers → Email**

- **Enable email signup** should be **off**.
- Confirm the admin invite API still works with it off. It does — invitations
  bypass the signup gate — but confirm it on this project rather than trusting
  the general claim.

Accounts in this system are admin-issued. `ROLE_ASSIGNMENT_MATRIX` and the
`/users` screen assume nobody can create one for themselves.

---

## 5. Record the project's email rate limits

**Authentication → Rate Limits**

Write down the project-level cap on outbound auth emails and confirm the
in-app resend throttle sits under it:

| Limit | Value | Where it is set |
|---|---|---|
| Resend cooldown | 60 seconds | `RESEND_COOLDOWN_SECONDS`, `lib/user-provisioning/policy.ts` |
| Resends per account per hour | 5 | `MAX_RESENDS_PER_HOUR`, same file |
| Supabase project cap | **record it here** | Supabase dashboard |

The in-app throttle exists to protect the project cap, which is **shared with
password recovery**. An administrator hammering a resend button is a plausible
reason the General Manager's reset link never arrives an hour later.

---

## 6. Verify, end to end, on a disposable address

Once 1–3 are done, do this once before telling anyone the feature is live:

1. Sign in as an administrator, open `/users`, invite a disposable address.
2. Confirm the invitation arrives — **in the inbox, not in spam**.
3. Open it on a **different device** from the one that sent it. This is the case
   PKCE cannot handle and `verifyOtp` can; it is the normal case in practice
   (invitation read on a phone, sent from a desk).
4. Confirm the page shows an explanation and a **Continue** button, and does not
   redeem the token until it is pressed.
5. Set a password, confirm the global sign-out lands on `/set-password/done`,
   then sign in with the new password.
6. Confirm the row on `/users` has moved from **Invited** to **Active**.
7. Deactivate the account and confirm the other browser session is refused on
   its very next request.

---

## Not dashboard work, but worth doing at the same time

🔴 **The seeded accounts' two email columns still disagree** (verified
2026-08-06, unchanged by this module). The ids match on all three accounts; the
addresses do not, on any of them:

| `public.users.email` | `auth.users.email` | Role |
|---|---|---|
| `admin@twd.test` | `admin@tanauanwd.gov.ph` | ADMIN |
| `gm@twd.test` | `gm@tanauanwd.gov.ph` | GM |
| `submitter@slw.test` | `admin@southlw.gov.ph` | SLW_SUBMITTER |

**Accounts issued through `/users` do not have this problem** — the invite path
writes one normalised address to both systems. It is the three hand-made rows
that are inconsistent. Repairing them means deciding which address is
authoritative, which is TWD's call rather than a developer's. Until it is
decided, the address people sign in with is the `auth.users` one.
