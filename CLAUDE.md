@AGENTS.md

# TWD–SLW Project Monitoring — persistent project context

**Read this before writing code.** This file is the standing context for this repository.
Do not re-plan the project, re-scaffold it, or propose a different stack, database, auth
provider, or folder layout. The decisions below are made. Build on what exists. If
something here contradicts the code, the code wins — fix this file in the same change.

---

## 1. What this system is

**Client:** Tanauan Water District (TWD), a government water district in Batangas, Philippines.

**Monitored partner:** South Luzon Water (SLW), a Manila Water Philippine Ventures subsidiary
and TWD's joint-venture partner, executing water infrastructure CAPEX projects (pipe
replacement, treatment facilities, service connections) in TWD's service area.

**Problem today:** SLW reports progress by sending files office-to-office to TWD, checked by
hand. No visibility between submissions, version confusion, no record of who submitted or
approved what, and the TWD General Manager manually compiles those files into board and
transparency reports.

**Goal:** SLW submits structured progress reports here; TWD monitors, reviews, approves and
exports official reports, with a complete audit trail.

**Scope boundary:** two organizations, TWD and SLW. This is **not** a multi-tenant SaaS
product — do not build org provisioning, billing, subdomains, or tenant onboarding. One
developer builds and maintains it; prefer the simplest thing that satisfies the rules in §8.

---

## 2. Roles

Enum `UserRole` in `prisma/schema.prisma` (values exist in Postgres type `"UserRole"`).

| Role | Org | Can do |
|---|---|---|
| `SLW_SUBMITTER` | SLW | Create/edit drafts, submit, resubmit returned reports. Sees **only** SLW's own data. |
| `GM` | TWD | Sees everything. Approves or returns with comments. Exports official reports. **Full user management, identical to ADMIN** — see below. |
| `TWD_VIEWER` | TWD | Read-only, **approved** data only. |
| `ADMIN` | TWD | Manages users, projects and baselines (`ProjectTarget`). Encode-on-behalf-of-SLW fallback when SLW cannot submit. |

Which roles each role may issue is `ROLE_ASSIGNMENT_MATRIX` in
`lib/user-provisioning/policy.ts`, and that map is the only place it is decided.
An account also has a **status** (§6), and a role alone never admits anybody —
`status` must be `ACTIVE`, checked in the proxy and again in `getCurrentUser()`.

🟡 **The GM provisions users on the same terms as ADMIN (TWD's decision,
2026-08-06), and the separation of duties that used to prevent is gone.** A GM
can issue an `SLW_SUBMITTER`, file an accomplishment report through it, and
approve that report as GM — one person completing a transaction end to end.
`assertNotSelf` still forbids self-promotion, but a GM may invite a second
`ADMIN` at an address they control, which reaches the same place in one more
step. **What remains is detection, not prevention:** every step writes an
`ActivityLog` row naming the actor (`USER_INVITED`, `USER_ROLE_CHANGED`,
`REPORT_SUBMITTED`, `REPORT_APPROVED`). If TWD's auditors ever ask for
prevention, the whole change is `GM: []` in that matrix — nothing else.

ADMIN is still the only role that registers projects and edits baselines, which
is why the last-admin guard stays.

Org membership is `User.orgId → Organization.type` (`OrgType`: `TWD` | `SLW`). Role alone is
never enough — check org too (§8).

---

## 3. Workflow

State machine on `ProgressReport.status` (`ReportStatus`):

```
DRAFT ──submit──▶ SUBMITTED ──approve──▶ APPROVED   (terminal, immutable)
                     │  ▲
                  return  └──resubmit──┐
                     ▼                 │
                  RETURNED ────────────┘
```

1. `ADMIN` registers a `Project` and its monthly `ProjectTarget` baselines (planned %).
2. `SLW_SUBMITTER` creates a `ProgressReport` for a project + period → `DRAFT`.
3. Submitter attaches files and submits → `SUBMITTED`, `submittedAt` set.
4. `GM` reviews. Approve → `APPROVED` + `ReviewAction(APPROVE)`. Return → `RETURNED` +
   `ReviewAction(RETURN)` with `comments` (comments required on return).
5. `RETURNED` reports are edited and resubmitted → `SUBMITTED`. Loop until approved.
6. `APPROVED` reports are **never edited**. A correction is a **new** `ProgressReport` row
   with `revisionNo + 1` and `supersedesId` pointing at the report it replaces.
7. `GM` exports approved data as the official report. Every step writes an `ActivityLog`.

---

## 4. Current build state

*Update only this section as work lands. Everything else should stay true for months.*

### DONE
- Next.js 16 App Router scaffold, Tailwind v4, shadcn (`components.json`, 8 primitives in `components/ui/`).
- Prisma schema with all 8 models + 5 enums (`prisma/schema.prisma`).
- Migrations `20260802075917_init`, `20260802080140_add_percentage_checks`,
  `20260802142613_project_date_revisions_and_log_details`,
  `20260802151941_report_correction_declaration` and
  `20260803091500_review_action_comment_required` — all applied.
- Prisma client singleton with the `@prisma/adapter-pg` driver adapter (`lib/prisma.ts`).
- Supabase clients: browser (`lib/supabase/client.ts`), server (`lib/supabase/server.ts`), proxy session refresh (`lib/supabase/proxy.ts`).
- Proxy at `proxy.ts` (root) — redirects unauthenticated requests to `/login`.
- `getCurrentUser()` in `lib/auth.ts` — Supabase user → `prisma.user` with org, redirects if missing/inactive.
- Email+password login at `app/login/page.tsx`; sign-out via `lib/server/auth/actions.ts`.
- App shell at `app/(app)/layout.tsx` — header with nav, signed-in identity and sign-out;
  wraps every authenticated screen. `/login` stays outside the group.
- RLS is **enabled** on all 8 public tables with **0 policies** (verified against the live DB) — deny-all for the publishable key. Prisma connects as the `postgres` role and bypasses it.
- `lib/authz.ts` — `assertRole`, `assertSameOrg`.
- **Module 1, project registry**: list/create/detail/edit/archive under `app/(app)/projects/`,
  with `lib/server/projects/{queries,actions,schema}.ts` and `ActivityLog` written in the same
  transaction as every mutation. Edit rules: descriptive fields, budget and dates stay editable
  once reports exist (dates preserve `originalStartDate`/`originalTargetCompletionDate`); the
  planned baseline locks the moment a report exists.
- Shared pure helpers: `lib/periods.ts` (the only place monthly reporting is assumed),
  `lib/money.ts` (peso strings, no float), `lib/constants.ts`, `lib/types/projects.ts`.
- **Starting a report persists it.** Choosing a period on `/reports/new` POSTs to
  `startReport` (`lib/server/reports/actions.ts`), which find-or-creates the `DRAFT` plus its
  `ActivityLog` in one transaction and redirects to `/reports/{id}/edit` — so the attachments
  panel is usable before anything is typed. It is a POST because Next prefetches `<Link>`
  targets, and a prefetched GET that creates rows would mint drafts from a hover. The lookup
  is unscoped (a period held by another org is taken either way) and `P2002` is caught and
  resumed, so a race lands both callers on one row. `actualPercentage` is `NOT NULL` and
  Prisma rejects an empty decimal, so a fresh draft stores `0`; `startReport` writes
  `createdAt` and `updatedAt` as one instant, making `updatedAt === createdAt` an exact
  "never modified" test, surfaced as `getReport().isUnfilled` and used by the edit page to
  seed blank fields. Abandoned empty drafts are inert — invisible to TWD, and offered back as
  "Continue draft" by `getNewReportContext`.
- **Module 2, report submission**: SLW inbox, draft/edit, submit with confirmation,
  returned-report handling and ADMIN encode-on-behalf under `app/(app)/reports/`, with
  `lib/server/reports/{queries,actions,schema,lookups}.ts`. Reported fields are declared
  once in `lib/report-fields.ts` — form, validation and display all read from it.
- **Module 3, GM review**: queue and decision screen under `app/(app)/review/`, with
  `lib/server/review/{queries,actions}.ts` and pure rules in `lib/review-rules.ts`.
  Only `GM` approves or returns. A decision is `updateMany` conditional on
  `status = SUBMITTED` plus `ReviewAction` plus `ActivityLog` in one transaction, so two
  concurrent approvals yield exactly one review action. Return comments are mandatory in
  the action *and* in the database (`return_requires_comment`). `ReviewTrail`
  (`components/review-trail.tsx`) renders the trail on both the review and report screens.
- `reportScopeFor(TWD_VIEWER)` is `APPROVED` only — corrected in module 3, was
  `SUBMITTED`+`APPROVED`. A viewer reads the record, and a report is only record once
  approved.
- **Module 4, monitoring dashboard**: portfolio + per-project drill-down under
  `app/(app)/dashboard/`, with `lib/server/dashboard/queries.ts` (reads only — this feature
  has no `actions.ts` and adds no mutation) and all pure rules in `lib/monitoring.ts`.
  Variance, overdue detection, the S-curve and attention ordering are defined **once**, in
  `lib/monitoring.ts`, on top of `primaryMetricDelta`, so review and dashboard can never
  disagree on a figure. Every figure comes from an `APPROVED` report; unapproved rows are
  read by a second query that selects **no** figures at all (`projectId, period, status,
  revisionNo` only), which is what makes leaking one impossible rather than merely unlikely.
  A period has ended iff `period < periodOf(now)`; overdue = ended + no `SUBMITTED`/`APPROVED`
  report. `RETURNED` is its own state, **aged** from the latest `RETURN` ReviewAction's
  `actedAt` (`daysSinceReturn`, stale at `STALE_RETURN_DAYS` = 14) and its own attention tier
  ranked directly below `overdue` — overdue leads because TWD holds nothing at all for that
  period, whereas a returned report is a submission TWD has read and rejected. Swap two
  numbers in `ATTENTION_TIER_ORDER` to flip that; nothing else depends on the order. Aging
  reads off the RETURNED row only, so resubmission clears it even though `ReviewAction` is
  append-only. Gaps stay `null` and break the polyline —
  nothing is interpolated. The chart is hand-built SVG in a server component (`_components/
  s-curve.tsx`); no charting library is installed and none was added. `--status-overdue` is
  the one new status token. `projectScopeFor` is now exported from
  `lib/server/projects/queries.ts` so both features scope against one definition.
- **Module 5, report attachments**: upload, scoped download and removal under
  `lib/server/attachments/{storage,queries,actions}.ts`, with all pure rules — allowlist,
  size cap, filename sanitisation, storage-path generation — in `lib/attachments.ts`.
  Files live in the PRIVATE `report-attachments` bucket at
  `{orgId}/{projectId}/{reportId}/{attachmentId}{ext}`; the client filename is display
  metadata only and never reaches a path, and the extension comes from the validated MIME
  type. Downloads go through `app/attachments/[id]/route.ts`, which authorizes against the
  parent report and 302s to a 60-second signed URL — no storage path is ever rendered into
  HTML. `canEditReport` / `editLockReason` in `lib/server/reports/lookups.ts` are now THE
  definition of "still changeable"; `getReport().canEdit` and both attachment actions call
  it, so evidence freezes at exactly the moment the figures do, for ADMIN too. Ordering is
  chosen so every failure leaves an inert blob rather than a broken row: upload is
  storage→database with a compensating delete, removal is database→storage.
  `ATTACHMENT_UPLOADED` / `ATTACHMENT_REMOVED` audit entries keep the filename permanently,
  which is why removal is a hard delete and needed no migration.
- Tests: `npm test` (mocked, fast) and `npm run test:integration` (real database, rows
  prefixed `__itest__`/`__itest2__`/`__itest3__`/`__itest4__`/`__itest5__`, cleaned up before
  and after; `__itest5__` also creates a second SLW organisation and removes its storage
  objects) — `lib/__tests__/{monitoring,attachments}.test.ts` plus
  `lib/server/{projects,reports,review,dashboard,attachments}/__tests__/`. The review
  integration test drives the whole loop and races two approvals against the live database;
  the dashboard one builds a project with a deliberate reporting gap and a revised target
  date; the attachment one hits real Storage and **fails loudly** if the bucket or
  `SUPABASE_SECRET_KEY` is missing rather than skipping.
- Users seeded — 🔴 **and the two tables disagree, verified 2026-08-06.** The ids match on
  all three accounts; the addresses do not, on any of them:

  | `public.users.email` | `auth.users.email` | Role |
  |---|---|---|
  | `admin@twd.test` | `admin@tanauanwd.gov.ph` | ADMIN |
  | `gm@twd.test` | `gm@tanauanwd.gov.ph` | GM |
  | `submitter@slw.test` | `admin@southlw.gov.ph` | SLW_SUBMITTER |

  `getCurrentUser()` never noticed because it joins on the id. **The address people sign
  in with is the `auth.users` one.** Anything that resolves a person from a typed email
  MUST go through `auth.users` and then to `public.users` by id — which is what
  `findAccountForRecovery` in `lib/server/auth/lookups.ts` does, and why. Repairing the
  drift means deciding which address is authoritative, which is TWD's call, not a
  developer's. No `TWD_VIEWER` account exists yet.
- **Module 6, password recovery**: three routes — `app/forgot-password/`,
  `app/reset-password/` and `app/reset-password/done/` — plus the `Forgot password?` entry
  point on the sign-in screen. Server code in `lib/server/auth/{actions,lookups}.ts`; all
  pure rules, copy and both state machines in `lib/password-reset.ts`. Shared shell in
  `components/auth-screen.tsx`. `PasswordInput` moved from `app/login/_components/` to
  `components/` (now used by two features) and gained an `autoComplete` prop;
  `LinkButton` moved from `app/(app)/_components/` to `components/` for the same reason,
  which also removed a layering inversion where `components/access-notice.tsx` was
  importing out of `app/`. `Field` gained an `action` prop for the label-row link.

  🔴 **The four rules this feature exists to hold, each of which has a failure mode
  behind it:**

  1. **`/reset-password` performs NO auth call on mount.** The emailed link lands on a
     page that renders an explanation and a `Continue` button; the token is spent only on
     an explicit press. TWD's mail is scanned (Microsoft 365 Safe Links or the Workspace
     equivalent), those scanners GET every URL in an inbound message, and a Supabase
     recovery token is single-use — so a GET-time exchange means the *scanner* burns the
     token and the real user is told his brand-new link has expired. Enforced by
     `initialResetState()` being pure, by `resetReducer` accepting `confirm` only from
     `awaiting_confirmation`, and by a test that reads the component source and fails if
     it ever contains `useEffect`.
  2. **`verifyOtp({ token_hash })`, never `exchangeCodeForSession`.** `@supabase/ssr`
     hard-codes `flowType: "pkce"`, and PKCE stores its verifier in the browser that
     *requested* the link — so the code exchange fails whenever the mail is opened on
     another device, which is the normal case. `verifyOtp` is stateless with respect to
     the browser. **This makes the recovery email template a hard requirement, not a
     preference — see NOT STARTED below.**
  3. **Recovery containment.** A successful exchange sets an `httpOnly` cookie
     (`RECOVERY_COOKIE_NAME`); `lib/supabase/proxy.ts` checks it **before** the
     signed-in check and bounces that session to `/reset-password` from everywhere else,
     `/login` included. Verified against the actual matcher — it excludes only
     `_next/static`, `_next/image`, `favicon.ico` and image extensions, so every app
     route reaches the proxy. It is containment, not a privilege boundary: the session is
     genuine, and anyone who completed recovery could set a password and sign in anyway.
  4. **Global sign-out.** `signOut({ scope: "global" })`, not the default local scope —
     a local sign-out would end the victim's browser session and leave the *attacker's*
     refresh token working, which is the one session the reset existed to kill. The
     integration test asserts a refresh token minted before the reset is rejected after
     it.

  Enumeration resistance: one success sentence for every outcome (unknown address,
  deactivated account, auth row with no `users` row, Supabase refusing the send), a
  1200 ms timing floor on both paths, and a rate-limit signal driven **only** by our own
  per-caller counter — Supabase's own 429 is folded into the success panel, because
  Supabase only rate-limits sends that actually happen and reporting it would mean
  "rate limited" == "this address exists". `RecoveryRequestResult` has no `not_found`
  variant and must never gain one. Audit: `PASSWORD_RESET_REQUESTED` and
  `PASSWORD_RESET_COMPLETED`, both `entityType: "User"`, attributed via the `auth.users`
  chain above; the typed address is deliberately never stored.

  🟡 The password change and its audit row **cannot share a transaction** — the password
  lives in `auth.users` and is changed through GoTrue's HTTP API, not through the Prisma
  connection. §7.4 is met as closely as two systems allow: the row is written immediately
  after the change and before the sign-out, and its failure is not swallowed.

  Tests: 76 new unit (`lib/__tests__/password-reset.test.ts`,
  `lib/server/auth/__tests__/recovery.test.ts`) and 8 new integration
  (`recovery.integration.test.ts`, rows prefixed `__itest6__`), which creates a **real,
  disposable auth user** via the admin API, mints a real token with
  `admin.generateLink`, and drives request → exchange → update → global sign-out →
  stale-token rejection against live Supabase. It never touches a seeded account.
- **UI/UX pass (design engineering)** across the whole authenticated surface. No behaviour,
  authorization, data rule or route changed. New shared components: `StatusPill` (the one
  pill, replacing six near-identical copies), `DataTable`/`Th`/`Td`/`RowTh` (the one table
  chrome, replacing four `HEAD_CELL` constants), `MetricDeltaText`, `FormAlert`,
  `SectionHeading`, `ThemeToggle`. New `eyebrow` / `num` / `press` utilities in
  `app/globals.css`. Dark theme is now actually wired (`lib/theme.ts` + pre-paint bootstrap)
  rather than being ~90 lines of tokens nothing rendered. Fixed along the way:
  `--font-sans` was self-referential so **Geist never applied**; `Field` rendered hint/error
  ids it never attached to the control; the login page had no `<form>` (Enter did not
  submit) and placeholder-only labels. See §10 for the resulting language.
- **Branding + palette pass.** No behaviour, authorization, data rule or route changed; all
  211 unit and 79 integration tests still pass. The client's seven-colour blue palette is
  now the institutional layer (`--brand-*`, role table in §10), the app header is a navy
  `--brand-900` band carrying the TWD seal, and `components/brand.tsx` is the one place
  either logo renders — with the non-equal co-branding rule enforced in code (§10). Status
  hues were kept semantic and "submitted" was moved **off blue to violet**, because blue now
  means chrome. Neutrals moved from warm hue 80 to cool hue 250 to match. `--input` was
  darkened to clear 3:1 as a control boundary; `--border` stays a hairline and §10 says why.
  Every shipped pair is measured in both themes in §10 and both greyscale severity ladders
  are monotonic. `--surface-selected` marks the current reporting period in the per-project
  period table. Plain-language fixes: Supabase auth errors are mapped to sentences that name
  the fix, report status meanings moved out of a hover-only `title` onto the reports table,
  and "cumulative accomplishment" and "planned baseline" are explained where they first
  appear.
- **Segmented theme switcher + dark-mode verification.** The cycling icon toggle
  (`app/(app)/_components/theme-toggle.tsx`, deleted) is replaced by a three-option
  segmented control, `components/theme-switcher.tsx`, in the app shell and on `/login`. No
  behaviour, authorization, data rule or route changed; 230 unit tests pass (211 before,
  plus 19 new in `lib/__tests__/theme.test.ts` — the first tests this module has had).
  `lib/theme.ts` gained `data-theme-choice`, `subscribeToTheme` and `writeThemeChoice` and
  lost `nextTheme`. Design, mechanism and measured contrast are in §10 under *Theme*. The
  dark palette was audited rather than assumed: every token pair was recomputed from
  oklch → sRGB → WCAG relative luminance, all clear AA, and **both greyscale severity
  ladders are monotonic** (light 0.799→0.936 increasing, dark 0.0347→0.0148 decreasing).
  There are **zero hardcoded colours** in `app/` or `components/` — every colour resolves
  through a token, which is why the hand-built S-curve theme-switches correctly. Found and
  reported, not silently fixed: `ring-ring/50` fails WCAG 1.4.11 on light surfaces (§10).
- **Responsive pass + login design.** No behaviour, authorization, data rule or route
  changed; 211 unit and 79 integration tests still pass. Every screen now works 320px up —
  strategy, breakpoint meanings and the per-screen decisions are in §10 under *Responsive*,
  which **supersedes** the old "mobile is not a target" rule. New: `RecordCard` /
  `RecordCardList` (the mobile half of every table), `MobileNav`, `pb-safe`/`px-safe`
  utilities, `viewport` export. Login rebuilt as a split institutional layout. 🔴 Fixed a
  real security regression from the branding pass: sign-in errors distinguished "email not
  confirmed" from a bad password, which allowed account enumeration — all credential
  failures now return one sentence.

- **Module 7, user provisioning and account lifecycle**: `/users` under
  `app/(app)/users/`, with `lib/server/users/{actions,queries,schema,lookups,authz,provider}.ts`
  and all pure rules in `lib/user-provisioning/{policy,provider}.ts`. It EXTENDS
  module 6 rather than duplicating it — see the flow generalisation below.

  🔴 **`ROLE_ASSIGNMENT_MATRIX` (`lib/user-provisioning/policy.ts`) is the one
  place provisioning rights are decided.** There is no literal role comparison
  for them anywhere else — not in an action, not in the invite dialog, not in
  the row menu, not in the nav. **`ADMIN` and `GM` both provision, identically**
  (TWD's decision of 2026-08-06 — see the separation-of-duties note in §2 for
  what that gave up). `ORG_TYPE_FOR_ROLE` pairs each role to a kind of
  organisation, so a "General Manager" inside SLW is unrepresentable.

  🟢 **Widening the matrix to the GM took one edit, and proved the claim.** The
  screen, the nav link, the invite dialog's role options, the row menu and all
  five server actions followed with no change — which is what the map was built
  for. One defect surfaced and was fixed in the same pass: a second list,
  `CROSS_ORG_PROVISIONERS`, also governed who could provision outside their own
  organisation, so a newly-empowered GM would have been unable to invite SLW
  submitters until somebody remembered it. Cross-org reach is now **derived** —
  you may administer an org type exactly when you can assign a role that lives
  there (`canAdministerOrgType`, `reachesOtherOrgTypes`) — so the matrix really
  is the only place, rather than nearly.

  🔴 **`User.isActive` is GONE, replaced by `User.status`
  (`PENDING_ACTIVATION` | `ACTIVE` | `DEACTIVATED`).** A boolean could not tell
  "invited, never signed in" from "issued and working", which is the whole of an
  invite flow. Migration `20260806120000_user_provisioning` is additive first and
  drops the column last, backfilling `isActive = false` to `DEACTIVATED` rather
  than to `ACTIVE`. It also adds `invitedAt/invitedById/activatedAt/
  deactivatedAt/deactivatedById` and a **unique index on `lower(email)`** —
  without it a second invitation typed with a capital letter inserts a duplicate
  profile row for one auth user, and `getCurrentUser()` (which joins on the id)
  resolves to whichever Postgres returns. RLS is untouched and still deny-all.

  🔴 **The last-admin guard takes row locks, and that is the point.**
  `assertAdminRemains` issues `SELECT … WHERE role='ADMIN' AND status='ACTIVE'
  AND id <> $1 ORDER BY id FOR UPDATE` **inside the same transaction as the
  write**. A plain `count()` under READ COMMITTED lets two administrators
  deactivating each other both pass and both commit, leaving zero — a permanent
  lockout repairable only by hand-editing production. The integration suite
  races exactly that and asserts one survivor.

  🔴 **The dual write, and what happens when it breaks.** Creating a user is two
  writes across two systems with no shared transaction. Auth user FIRST (a
  profile row pointing at a nonexistent auth user is worse — it satisfies every
  FK while being unusable), profile row second; profile insert fails →
  compensating `provider.hardDelete`, the ONLY permitted use; that fails too →
  a `RECONCILIATION_REQUIRED` audit row carrying the orphaned UUID **and** an
  error naming the UUID on screen. **The real safety net is the proxy, not the
  rollback** — see below.

  **Deactivation is never a delete.** Profile+audit in one transaction (so the
  guard is transactional), then `setBanned`, then `revokeSessions`. 🟡 That
  ordering departs from the brief's ban→revoke→profile: the guard's row locks
  cannot be held across two HTTP calls to Supabase. The property survives,
  because the profile row is the enforcement — the proxy reads `status` on every
  request, so the account is locked out the instant the transaction commits. If
  the Supabase half fails the change is **not** rolled back (that would re-admit
  someone TWD just removed) and the message says what is left to do.
  🟡 `revokeSessions` deletes from `auth.sessions`/`auth.refresh_tokens` via
  Prisma, because `auth-js` has **no admin logout-by-id** — verified:
  `GoTrueAdminApi.signOut(jwt, scope)` needs the user's own JWT
  (`node_modules/@supabase/auth-js/dist/main/GoTrueAdminApi.js:67`). The
  `postgres` role's DELETE privilege on both tables was checked against the live
  database, not assumed. It is the one write this system makes into GoTrue's
  schema, and it is data, never a migration.

  **Reactivation restores to the RIGHT state**: `PENDING_ACTIVATION` when
  `activatedAt` is null, because somebody invited and switched off before ever
  setting a password has no password to come back to.

  **Resend throttle**: 60s cooldown + 5/hour, counted from `ActivityLog` rather
  than a column (the audit trail already records every send, and two numbers
  drift). Checked and advanced inside one transaction with `FOR UPDATE`, before
  the send — so a failed send still consumes one, deliberately, because the
  alternative lets a slow-failing mailer be retried without limit. No automatic
  retries. The quota it protects is **project-level and shared with recovery**.

  `lib/supabase/admin.ts` is the third use of the secret key (a factory, never a
  module-level singleton). `ProvisioningProvider` exists so **integration tests
  never touch the real mailer** — and so the compensating-delete and
  reconciliation paths are reachable at all.

  Audit: `USER_INVITED`, `USER_INVITE_RESENT`, `USER_ACTIVATED`,
  `USER_DEACTIVATED`, `USER_REACTIVATED`, `USER_ROLE_CHANGED` (both roles
  recorded — "changed to GM" without the previous value is unauditable),
  `RECONCILIATION_REQUIRED`. Actor in `userId`, target in `entityId`.

- **Module 6 generalised to serve both emailed-password flows.** `/set-password`
  is `/reset-password`'s twin: same `PasswordLinkFlow` component (moved to
  `components/`, along with `PasswordRequirements`), same `verifyOtp` →
  `updateUser` → `signOut({ scope: "global" })` sequence, same Safe Links
  airlock, same password rules. What differs lives in `FLOW_DETAIL` in
  `lib/password-reset.ts`. **`confirmRecoveryLink` → `confirmAccessLink(hash,
  flow)`; `updatePasswordAfterRecovery` → `completePasswordSetup`.**

  🔴 **The containment cookie now carries WHICH flow it is**
  (`twd-account-access`, value `recovery` | `invite`; was `twd-password-recovery`
  holding `"1"`). The shipped check asked only "is a cookie present", which was
  correct with one restricted session type and becomes a real hole with two: a
  recovery session could reach `/set-password`, where completing the form runs
  the ACTIVATION path, and an invite session could reach `/reset-password`,
  where completing it sets a password and leaves the account
  `PENDING_ACTIVATION` forever — a working credential on an account the proxy
  then refuses, with nothing to explain it. One function, keyed on the type.
  `completePasswordSetup` reads the flow from that `httpOnly` cookie and never
  from an argument, so nothing a caller can type decides what completing does.

  🔴 **A dead INVITE offers no self-service way out, and says so.**
  `/forgot-password` returns its reassuring success panel and sends nothing for a
  `PENDING_ACTIVATION` account, so offering "request a new link" there would stop
  a new officer asking anyone for help. `FLOW_DETAIL.invite.deadLinkAction` is
  `null` by design.

- 🔴 **The proxy now enforces the account-state boundary** (`lib/supabase/proxy.ts`).
  Two unconditional checks on every authenticated request: **no profile row** →
  global sign-out + `/login?session=unknown-account`; **status not `ACTIVE`** →
  global sign-out + `/login?session=inactive-account`. The first contains the
  orphan a failed dual-write leaves; the second makes deactivation take effect
  within one request even if revocation was missed. Both sign out **globally** —
  a bare redirect with the cookie intact makes `/login` and the app disagree
  forever. It runs Prisma in the proxy, which is possible because **Next 16's
  proxy defaults to the Node.js runtime** (verified in
  `node_modules/next/dist/docs/.../proxy.md`); a DB failure **fails open** and
  lets `getCurrentUser()` decide, because a connection blip must not sign out the
  whole District. `lib/session-boundary.ts` holds the param and the copy and is
  **pure** — importing them from the proxy pulled Prisma into the browser bundle,
  which the containment test caught.

- `lib/user-provisioning/policy.ts` is **client-safe and must stay that way**;
  the throwing guards live in `lib/server/users/authz.ts`. An earlier revision
  imported `assertSameOrg` into the policy module and shipped `lib/authz.ts` to
  the browser (CLAUDE.md §7.2). `lib/authz.ts`'s two guards now take structural
  shapes rather than a whole `User`, so the org check can route through
  `assertSameOrg` without a cast.

- **Tests: 381 unit and 114 integration, all passing** (from 230 / 79). New:
  `lib/user-provisioning/__tests__/policy.test.ts`,
  `lib/server/users/__tests__/{authz,provisioning,provisioning.integration}.test.ts`
  (`__itest7__` rows), and `lib/__tests__/secret-containment.test.ts` — a static
  import-graph walk asserting no `'use client'` module transitively reaches
  `lib/supabase/admin.ts`, `lib/prisma.ts` or `lib/authz.ts`. It skips
  `import type` (erased at compile time) and `'use server'` modules (replaced by
  a client reference at the boundary), or it would fail on correct code.

### IN PROGRESS
- Nothing is half-built in code.

### NOT STARTED
- RLS policies as a checked-in migration — RLS was enabled outside `prisma/migrations/`, so it is not reproducible from this repo.
- **Supabase storage setup is deployment config, not code.** The `report-attachments`
  bucket and `SUPABASE_SECRET_KEY` are both in place as of 2026-08-04 (bucket verified
  `public = false`, zero policies on `storage.objects` — deny-all, same posture as the
  public tables), and the full attachment integration suite passes against real Storage.
  A fresh environment must repeat both steps; until then uploads fail with a clear error
  and the attachment integration test refuses to run rather than skipping.
- Corrections after approval: `revisionNo` / `supersedesId` are still unused. Reversing a
  mistaken decision has no path — `ReviewAction` is append-only by design, so this is a
  new report, not an edit.
- A browse screen for approved reports beyond the list on `/review` and the per-project
  period table on `/dashboard/[projectId]`.
- Export (report generation) — no export code, no chosen format. When it lands it must read
  its figures from `lib/server/dashboard/queries.ts`, not recompute them.
- ~~Landing page: `app/page.tsx` and `app/layout.tsx` metadata are still create-next-app
  defaults.~~ Both replaced in the UI/UX pass. ~~Note `app/page.tsx` is only reachable by a
  signed-in user trimming the URL — the proxy sends anonymous requests to `/login` — and it
  is deliberately not a redirect, since routing was out of scope for a design pass.~~
  **`app/page.tsx` is now a redirect, not a page**: `/` sends a signed-in caller to
  `/dashboard` and everyone else to `/login`. There is no public content in this system, so
  the root has nothing of its own to say, and the landing copy it used to render duplicated
  the sign-in screen's institutional panel. A signed-in caller is deliberately NOT sent to
  `/login` — showing a sign-in form to someone already authenticated reads as a dead
  session. The anonymous case is also covered by the proxy; it is repeated in the page so
  the rule survives a change to the proxy's matcher.
- 🔴 **Two pieces of Supabase configuration the recovery flow does not work without.**
  Both are dashboard settings, not code, and neither is reproducible from this repo:

  1. **The recovery email template must use `{{ .TokenHash }}`, not
     `{{ .ConfirmationURL }}`.** Authentication → Emails → Reset Password, body:
     `{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&type=recovery`.
     With the DEFAULT template the emailed URL points at Supabase's own
     `/auth/v1/verify`, which consumes the token server-side *before* the browser ever
     reaches this app — so a mail scanner burns it and **no amount of care in our code
     can prevent it.** The airlock page only works because the link points at us.
  2. **Redirect URL allowlist.** Authentication → URL Configuration. Site URL and
     Redirect URLs must include `http://localhost:3000/reset-password` **and**
     `https://project-monitoring-drab.vercel.app/reset-password` (the deployed origin,
     confirmed from the auth logs on 2026-08-06). Supabase silently falls back to the
     Site URL when `redirectTo` is not allowlisted, so this fails without an error.
     The app reads `NEXT_PUBLIC_SITE_URL` and refuses to build a link without it —
     deliberately, rather than deriving the origin from the `Host` header, which is
     attacker-controlled and would let someone redirect another person's reset link.
- 🔴 **Custom SMTP is configured but in TESTING MODE, so mail reaches exactly one
  address and password recovery is still NOT production ready.** Updated 2026-08-07
  from the auth logs, not assumed. Supabase now sends through **Resend on an
  unverified domain**, and Resend's sandbox rule is that a testing sender may only
  mail *the account owner's own address*. Every `/recover` and `/invite` to anyone
  else fails at the provider:

  ```
  POST /recover → 500 unexpected_failure
  gomail: could not send email 1: 550 "You can only send testing emails to your own
  email address (danjowjavier@gmail.com). To send emails to other recipients, please
  verify a domain at resend.com/domains, and change the `from` address to an email
  using this domain."
  ```

  Observed for `dalidajohnemmanuel@gmail.com` on both flows (`/invite` 2026-08-06
  15:59 and 16:16, `/recover` 2026-08-07 06:36); `danjowjavier@gmail.com` — the
  Resend account owner — succeeded minutes later on the same code path. So the
  discriminator is the **recipient**, never the account, the role or how the account
  was created.

  🔴 **This failure is INVISIBLE from the UI, by design.** Module 6's
  enumeration-resistance folds a refused send into the ordinary success panel
  (`RecoveryRequestResult` has no failure variant and must not gain one), so the
  requester is told to check their inbox and nothing ever arrives. **The auth logs
  are the only place this shows.** When someone reports "forgot password does not
  work", read them first — do not debug the account.

  **The fix is one setting, not code:** verify a domain at `resend.com/domains`, then
  set the `from` address to that domain in Authentication → Emails → SMTP Settings.
  Nothing in `lib/server/auth/` or `lib/password-reset.ts` changes.

  *Previously recorded here and still true of the built-in mailer* (which this
  replaced): it returns **429 `over_email_send_rate_limit`** after a couple of sends
  and is not for production use. Also worth knowing: Supabase rejects some domains
  outright with `email_address_invalid` (it 400s on `@example.com`), and this flow
  correctly folds that into the ordinary success panel too.
- `/auth` callback route (the proxy already exempts `/auth`). Password reset itself is
  built — see module 6 above.
- 🔴 **Three more pieces of Supabase configuration, added by module 7, written up
  in `docs/user-provisioning-setup.md`.** The **Invite** email template is a
  SEPARATE template from Reset Password and is still on Supabase defaults — it
  must use `{{ .SiteURL }}/set-password?token_hash={{ .TokenHash }}&type=invite`,
  or a mail scanner burns every invitation before it is read. `/set-password`
  must be added to the redirect allowlist in its own right. And public email
  signup must be confirmed disabled. Custom SMTP (already outstanding above)
  blocks this module harder than it blocks recovery: a reset in spam annoys
  someone who has an account, an invitation in spam means they never get one.
- No `TWD_VIEWER` account, so that role's screens are untested by hand. A
  `TWD_VIEWER` can now be created from `/users` rather than by hand in the
  Supabase dashboard.
- Changing an existing user's email address. Deliberately out of scope — it is a
  separate flow with its own confirmation loop on both addresses, and this
  deployment's two email columns already disagree (see the seeding note above).

---

## 5. Stack and version-specific gotchas

Installed (from `package.json` / `prisma --version`): **next 16.2.12**, **react 19.2.4**,
**prisma + @prisma/client 7.9.1**, **@prisma/adapter-pg 7.9.1**, **pg 8**,
**@supabase/ssr 0.12.4**, **@supabase/supabase-js 2**, **tailwindcss 4**, **@base-ui/react 1.6**,
**typescript 5**.

- **Middleware is called Proxy in Next 16.** The file is `proxy.ts` at the project root and
  exports `proxy` (verified: `node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md`).
  Do not create `middleware.ts`; only one proxy file is supported.
- **The proxy is not authorization.** Next's own docs call it suitable for optimistic checks
  only, not session management or authorization. It refreshes the Supabase cookie and
  redirects anonymous users. Nothing else.
- **Server Actions are reachable by direct POST**, not only through your UI. Every one
  authenticates and authorizes itself (§8).
- **`cookies()` and `headers()` are async** — `await cookies()`, as in `lib/supabase/server.ts`.
- **Dev runs on Webpack, not Turbopack:** `npm run dev` is `next dev --webpack`. Keep the flag.
- **Prisma 7 requires a driver adapter** for SQL. `lib/prisma.ts` passes `PrismaPg` and uses
  `DATABASE_URL` (pgbouncer pooler, port 6543).
- **The datasource URL lives in `prisma.config.ts`, not `schema.prisma`.** The `datasource db`
  block has no `url`. The CLI uses `env('DIRECT_URL')` (port 5432, non-pooled) — migrations
  must not run through the pooler. `prisma.config.ts` loads `.env.local` via `dotenv`.
- **Generator is the legacy `prisma-client-js`**, so `import { PrismaClient } from '@prisma/client'`
  is correct *here*. Prisma 7's default is the `prisma-client` generator with a required
  `output` path (`.gitignore` already contains `/lib/generated/prisma`, suggesting a planned
  switch). If you switch generators, update every import in the same change.
- **Raw SQL must quote camelCase identifiers.** Columns are camelCase (`"actualPercentage"`,
  `"projectId"`); tables are snake_case via `@@map`. See
  `prisma/migrations/20260802080140_add_percentage_checks/migration.sql`.
- **`Decimal` fields** (`budget`, `plannedPercentage`, `actualPercentage`) come back as Prisma
  `Decimal` objects, not numbers. Convert at the server boundary before passing to a client
  component or serializing.
- **Tailwind v4 is CSS-first.** There is no `tailwind.config.*`; theme lives in
  `app/globals.css` (`@import "tailwindcss"`, `@theme inline`). `components.json` has
  `"config": ""` — correct, leave it.
- **shadcn here is Base UI, not Radix** (`style: "base-nova"`; `components/ui/*` import from
  `@base-ui/react/*`). Copy-pasted Radix-based shadcn snippets will not compile. Add
  primitives with the shadcn CLI rather than by hand.
- **Env var naming:** the code reads `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (new Supabase
  naming), not `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Required names: `DATABASE_URL`, `DIRECT_URL`,
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and — added by module 5
  — `SUPABASE_SECRET_KEY` (legacy `SUPABASE_SERVICE_ROLE_KEY` is accepted as a fallback).
  Module 6 adds **`NEXT_PUBLIC_SITE_URL`** (absolute origin, no trailing slash), which is
  where recovery links are told to land. `recoveryRedirectUrl()` throws rather than
  guessing if it is missing.
- **`@supabase/ssr` hard-codes `flowType: "pkce"`** for both its browser and server
  clients (`node_modules/@supabase/ssr/dist/main/createServerClient.js:33`). That is
  correct for sign-in and **wrong for anything opened from an email**, because the PKCE
  verifier lives in the browser that started the flow. Email-link flows use
  `verifyOtp({ token_hash, type })`, which reads no local storage. See module 6.
- **The secret key is for Storage only**, read at call time in
  `lib/server/attachments/storage.ts` (`server-only`) and nowhere else. It exists for the
  same reason Prisma connects as `postgres`: authorization is decided in server code, and
  both the tables and `storage.objects` are RLS-deny-all for the publishable key. Uploading
  with the user's own session instead would need storage policies that re-derive report
  ownership in SQL — a second, divergent copy of `lib/server/reports/lookups.ts`. Do not add
  a third use of this key without the same kind of reason.
- **Server Action bodies default to 1 MB.** `next.config.ts` raises
  `experimental.serverActions.bodySizeLimit` above `MAX_ATTACHMENT_BYTES`, deriving it from
  that one constant. Raising the file limit without it turns "file too large" into an opaque
  request failure.
- *Unverified:* whether `pg`'s pooled connection needs `prepare: false` under this pooler
  config — confirm before assuming it.

---

## 6. Data model

Prisma models → Postgres tables (via `@@map`). Field names below are the actual column names.

- **`Organization` → `organizations`**: `id`, `name`, `type` (`OrgType`), `createdAt`.
- **`User` → `users`**: `id` (**Supabase auth user id — no `@default`, set it explicitly**),
  `orgId`, `name`, `email` (unique, **stored trimmed and lowercased**; a unique index
  on `lower(email)` enforces that in the database), `role` (`UserRole`),
  `status` (`UserStatus`: `PENDING_ACTIVATION` | `ACTIVE` | `DEACTIVATED`, default
  `ACTIVE` — **replaced `isActive`**), `lastLogin?`, `createdAt`, plus the
  provisioning trail `invitedAt?`, `invitedById?`, `activatedAt?`,
  `deactivatedAt?`, `deactivatedById?` (the last two pairs are self-relations,
  `ON DELETE RESTRICT`).
- **`Project` → `projects`**: `id`, `name`, `location`, `budget` `Decimal(15,2)`, `contractor`,
  `startDate`, `targetCompletionDate`, `status` (`ProjectStatus`, default `ONGOING`),
  `createdById`, `createdAt`, `updatedAt`.
- **`ProjectTarget` → `project_targets`**: `id`, `projectId`, `period` (string `"2026-08"`),
  `plannedPercentage` `Decimal(5,2)`.
- **`ProgressReport` → `progress_reports`**: `id`, `projectId`, `period`, `actualPercentage`
  `Decimal(5,2)`, `workAccomplished`, `issues?`, `remarks?`, `status` (`ReportStatus`, default
  `DRAFT`), `submittedById`, `submittedAt?`, `revisionNo` (default 1), `supersedesId?`
  (self-relation), `createdAt`, `updatedAt`.
- **`Attachment` → `attachments`**: `id`, `reportId`, `filename`, `storagePath`, `fileSize`,
  `mimeType`, `uploadedById`, `uploadedAt`.
- **`ReviewAction` → `review_actions`**: `id`, `reportId`, `action` (`ReviewActionType`:
  `APPROVE` | `RETURN`), `comments?`, `actedById`, `actedAt`.
- **`ActivityLog` → `activity_logs`**: `id`, `userId`, `orgId`, `entityType`, `entityId`,
  `action`, `ipAddress?`, `createdAt`.

Database-level constraints actually present:

- Unique: `users.email`; **`users(lower(email))`** (functional index — Prisma cannot
  express it, so it exists only in the migration); `project_targets(projectId, period)`;
  `progress_reports(projectId, period, revisionNo)`.
- Check: `actual_percentage_range` on `progress_reports."actualPercentage"` (0–100);
  `planned_percentage_range` on `project_targets."plannedPercentage"` (0–100).
- FKs: all `ON DELETE RESTRICT` except `attachments.reportId` (`CASCADE`) and
  `progress_reports.supersedesId` (`SET NULL`). **Nothing is hard-deleted** — use
  `Project.status = ARCHIVED` and `User.isActive = false`.
- Indexes: `users(orgId)`, `projects(status)`, `progress_reports(status)`,
  `progress_reports(projectId, period)`, `attachments(reportId)`, `review_actions(reportId)`,
  `activity_logs(entityType, entityId)`, `activity_logs(createdAt)`.

There is **no `orgId` on `Project` or `ProgressReport`.** Cross-org filtering goes through
`submittedBy.orgId` / `createdBy.orgId`. If that turns out to be wrong for the export or
dashboard, propose a migration — do not fake it in application code.

---

## 7. Non-negotiable rules for all code

1. **Three independent security layers, always all three.**
   (a) The proxy redirects unauthenticated requests. (b) Every server action and every
   server-side data function calls `getCurrentUser()` and then `assertRole` / `assertSameOrg`.
   (c) RLS denies the publishable key at the database. The proxy is a network boundary, never
   authorization. Never rely on the UI hiding a button.
2. **No business queries from client components.** `prisma` is imported only under
   `lib/server/**`, `lib/prisma.ts`, and `lib/auth.ts`. A `'use client'` file must never
   import Prisma, `lib/authz.ts`, or anything reading a secret.
3. **Cross-org isolation is enforced server-side on every read and write.** `SLW_SUBMITTER`
   queries are always scoped to their own org; `TWD_VIEWER` only ever sees `APPROVED` rows.
   Scope in the `where` clause — never fetch then filter in JS.
4. **Audit every state change.** Create/submit/return/approve/export writes an `ActivityLog`
   row in the **same transaction** as the change (`prisma.$transaction`).
5. **Approved is immutable.** No code path updates a row whose `status` is `APPROVED`.
   Corrections insert a new report with `revisionNo + 1` and `supersedesId` set.
6. **No shared accounts.** Every human has their own `User` row tied to a Supabase auth id.
   When `ADMIN` encodes on behalf of SLW, the acting admin is the `submittedById`/log actor —
   record it as encoded-on-behalf, never impersonate.
7. **Attachments:** files go to Supabase Storage, metadata to the `attachments` table.
   Validate mime type and size server-side, store the storage path (not a public URL), and
   serve through signed URLs generated server-side after an authorization check.
8. **Submission UX:** submitting is destructive-ish and government-facing — confirm before
   submit/approve/return, disable the button while in flight, and surface server-side
   validation errors on the form rather than throwing.
9. **Secrets never in git.** `.env*` is gitignored and must stay so. Never paste connection
   strings, keys, or JWTs into code, docs, prompts, or commit messages.
10. **Migrations, not drift.** Schema changes ship as `prisma migrate dev` migrations checked
    into `prisma/migrations/`. Anything applied by hand in the Supabase dashboard (RLS
    policies included) must be back-filled into a migration.

---

## 8. Open questions — ask, do not assume

Unanswered by the client. If a task depends on one, ask; do not invent an answer and build on it.

1. **Reporting period** — monthly, quarterly, or per-milestone? (`period` is a free string
   `"2026-08"` today, which assumes monthly.)
2. **What is actually in SLW's current report file** — the real fields have not been seen.
3. **Must the export match an existing official layout** (board/transparency template)?
4. **Has SLW formally agreed to use the portal** — this determines whether the ADMIN
   encode-on-behalf path is the fallback or the primary flow.

---

## 9. Folder structure and file placement

There is **no `src/` directory**. Paths are aliased `@/*` → repo root (`tsconfig.json`).

```
app/               Routes only: page.tsx, layout.tsx, loading.tsx, error.tsx, route.ts
  login/           Public auth screen (proxy exempts /login and /auth) — outside the shell
  forgot-password/ Module 6 — request a reset link. Public.
  reset-password/  Module 6 — redeem the link, set the password. Public; a recovery
                   session is CONFINED here by the proxy. `done/` is the confirmation,
                   public because a global sign-out has just revoked every token.
  (app)/           Every authenticated screen; layout.tsx is the app shell
    _components/   Shell pieces: page-shell.tsx, main-nav.tsx, sign-out-button.tsx
    dashboard/     Post-login landing
    projects/      Module 1 — registry, with its own _components/
    reports/       Module 2 — SLW submission
    review/        Module 3 — GM queue and decision screen
    users/         Module 7 — the account register (ADMIN writes, GM reads)
  set-password/    Module 7 — redeem an INVITE. Public; an invite session is
                   CONFINED here by the proxy, exactly as /reset-password
                   confines a recovery one. `done/` is the confirmation.
components/ui/     shadcn/Base UI primitives — generated by the shadcn CLI, don't hand-edit
components/        Shared app components used by 2+ features (none yet)
lib/               Cross-cutting helpers: prisma.ts, auth.ts, authz.ts, constants.ts, utils.ts
lib/supabase/      Supabase client factories: client.ts (browser), server.ts, proxy.ts
lib/server/        Server-only feature code (see below)
prisma/            schema.prisma + migrations/ (never edit an applied migration)
public/            Static assets
proxy.ts           Root — Next 16 proxy (ex-middleware)
```

**Where new files go**

| Kind of file | Location |
|---|---|
| Route / page (authenticated) | `app/(app)/<feature>/page.tsx` (dynamic: `.../[id]/page.tsx`) |
| Component used by one route subtree | `app/(app)/<feature>/_components/<name>.tsx` |
| Component used by 2+ features | `components/<name>.tsx` |
| shadcn primitive | `components/ui/<name>.tsx` — add via the shadcn CLI |
| Server action (mutation) | `lib/server/<feature>/actions.ts` — `'use server'` at the top |
| Server-side read / business logic | `lib/server/<feature>/queries.ts` |
| Input validation for a feature | `lib/server/<feature>/schema.ts` |
| Database access | `lib/prisma.ts` only — no second client |
| Authorization helpers | `lib/authz.ts` (`assertRole`, `assertSameOrg`) |
| Types shared client+server | `lib/types/<feature>.ts` |
| Pure domain helper needed by both sides | `lib/<concept>.ts` (`periods.ts`, `money.ts`, `report-fields.ts`) — no DB, no secrets |
| Server helper shared by queries and actions | `lib/server/<feature>/lookups.ts` — takes a Prisma client, never called from `app/` |
| Constants (labels, status maps) | `lib/constants.ts` |
| Generic utilities | `lib/utils.ts` (keep it tiny — feature logic belongs in `lib/server/`) |
| Tests | `__tests__/` next to what it tests, `<name>.test.ts` |

**Feature grouping.** Features are `projects`, `reports` (submission), `review`, `dashboard`,
`export`. A feature's server code stays in one folder — `lib/server/<feature>/` — and its
UI in `app/(app)/<feature>/`. Do not scatter feature logic into generic `utils`/`helpers`.

**Client/server separation (hard rule).** Everything touching the database, secrets, or
authorization lives under **`lib/server/`** (plus `lib/prisma.ts`, `lib/auth.ts`, `lib/authz.ts`).
Every file in `lib/server/` starts with `import 'server-only'`. Never import from
`lib/server/` in a `'use client'` file — except a `'use server'` action module, which the
framework replaces with a client reference (`archive-project-dialog.tsx` does this).

**Naming.** Directories lowercase kebab-case. File names kebab-case
(`review-panel.tsx`, `report-table.tsx`); React components exported PascalCase. Server-action
files are always named `actions.ts`, read modules `queries.ts`. Indentation in existing files
is inconsistent (tabs in `app/login/`, spaces in `app/page.tsx`) — **use tabs** and match the
file you are editing.

**Repo root is for framework and tooling config only** (`next.config.ts`, `prisma.config.ts`,
`proxy.ts`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs`, `components.json`,
`package.json`, `AGENTS.md`/`CLAUDE.md`). Prompts, scratch notes, generated exports, SQL
snippets and one-off scripts go in `docs/` — not the root, not `app/`. Editor swap files
(`*.swp`) must never be committed.

**Worked example — the GM review screen, as built:**

```
app/(app)/review/page.tsx                        queue of SUBMITTED reports + approved list
app/(app)/review/[id]/page.tsx                   one report, server component
app/(app)/review/_components/review-decision.tsx 'use client', approve/return dialogs
app/(app)/review/_components/queue-table.tsx     server, both halves of the queue screen
lib/server/review/queries.ts   getReviewQueue, getReviewQueueCount,
                               getReportForReview, getReviewTrail
lib/server/review/actions.ts   approveReport, returnReport ('use server')
lib/review-rules.ts            pure, client-safe: parseReviewComment, MAX_REVIEW_COMMENT
```

---

## 10. Design language

Formal, legible, restrained — a government record system, not a consumer dashboard. No
gradients, no decorative animation, no charts that do not carry information. The output of
this product reaches a board, LWUA and public transparency disclosure, so it should read
closer to a well-set financial statement than to a SaaS dashboard. Match this rather than
reinventing per module.

**Branding — the two marks and the rule between them.** `components/brand.tsx` is the only
file that renders either logo. Assets live in `public/brand/`, copied from `assets/logo/`.

*What exists, verified 2026-08-05:* `twd-seal.png` (563×563, PNG with alpha, circular seal)
and `slw-lockup.png` (750×731, PNG with alpha, stacked symbol over "SOUTH LUZON WATER" over
a two-line subsidiary tagline). **There is no SVG, and no light/dark, horizontal or
symbol-only variant of either.** Do not fabricate one — in particular, do not crop the SLW
symbol out of its lockup.

- 🔴 **TWD owns the application; SLW is the party it monitors. Never co-brand as equals.**
  The TWD seal carries the app — header band, sign-in, landing page — and appears exactly
  once per screen. The SLW lockup appears **only where SLW is the subject of the record
  being read**: the "who filed this" block on `/review/[id]` and on `/reports/[id]`. It is
  never a second header logo. Two marks at equal size would state a partnership of equals,
  which misdescribes a government agency and its JV contractor.
- 🔴 **`SlwAttribution` is withheld when a TWD admin encoded on SLW's behalf.** The artwork
  would assert that SLW filed the report, and they did not. That case gets words only.
- Never recolour, stretch, rotate, add effects to, or place a mark on a busy background.
  Aspect ratio is preserved at every size; clear space is the `p-px` in `CLEAR_SPACE`.
- Raster constraint: sizes are chosen so intrinsic pixels stay at or above 2×. The seal is
  used at 34px (header), 52px (sign-in) and 64px (landing) — 8×–17×. **`SlwLockup` must not
  go below `height={56}`**: the tagline inside the artwork stops being readable, which is
  why the component's prop is typed `56 | 64 | 72` rather than `number`. Callers with less
  room than that use the organisation's name as text.
- `alt` names the organisation on both marks. Both sit only on plain card or on the navy
  band.

🔴 **Two corrections to what this section used to claim, both from measuring the actual
pixels (2026-08-05) rather than from looking at the artwork:**

1. **There is no `assets/logo` directory in this repo.** `public/brand/` is the only
   location either mark exists in. Any future note about "the source assets" must point at
   `public/brand/`, or the assets must actually be added.
2. **The TWD seal has no white keyline.** The previous claim that "the seal's white keyline
   holds it against the navy band" is false: of the opaque pixels in the outer 86–98% of its
   radius, only **19.3%** are light. What actually holds the mark on navy is its own
   **white lettering ring** ("TANAUAN WATER DISTRICT · BATANGAS · 1988") and the yellow
   inner rule, both of which measure ~17:1 against the band. The conclusion is unchanged —
   the seal reads correctly on the band — but the reason matters if the artwork is ever
   re-cropped or re-traced.

**Both marks survive dark mode unmodified, and neither needed a variant** (verified by
compositing each PNG over all four real surfaces and inspecting the result):

- **TWD seal** — a self-contained circular seal, not a dark-on-transparent glyph. Its ink is
  bimodal: 53% dark navy/red, 31% light (white lettering and the droplet). It reads on light
  card, light page, dark card and the navy band alike. 🟢
- **SLW lockup** — the artwork **carries its own opaque white disc**, which is why 85.5% of
  its pixels are above 0.9 luminance. On a dark surface it renders as a white circle with
  the teal symbol and wordmark on it — fully legible, entirely undistorted. 🟢 Its internal
  teal-on-white contrast is ~3.0–3.5:1, which is the client's artwork and is exempt under
  WCAG 1.4.3 (text that is part of a logo has no contrast requirement). **Do not "fix" it.**

Neither mark is recoloured, filtered, or given a dark-mode substitute, and none is needed.
🔴 If a future asset ever *is* a bare dark-on-transparent mark, the answer is a container
with a light fill or a supplied light variant — **never a CSS filter or an inverted
government seal.**

**App icon.** The browser-tab and home-screen icon is the TWD seal, via the Next 16 metadata
file convention (`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/01-metadata/app-icons.md`)
— Next emits the `<link>` tags, so nothing is declared in `app/layout.tsx`:

| File | Emitted as | Notes |
|---|---|---|
| `app/icon.svg` | `rel="icon" type="image/svg+xml" sizes="any"` | Vector, crisp at any DPI. 218 KB — see the caveat below. |
| `app/favicon.ico` | `rel="icon" sizes="16x16"` | Multi-size (16/32/48 PNG-in-ICO), 13 KB. Carries the tab in browsers that prefer `.ico`, and gives the small sizes explicitly rather than letting the browser downscale a detailed seal. |
| `app/apple-icon.png` | `rel="apple-touch-icon" sizes="180x180"` | 🔴 **Opaque navy `#001D39` field, not transparent.** iOS composites transparency to black and masks to a rounded square, so the seal is inset with a margin the mask cannot clip. |

🔴 **`public/twd-seal.svg` as originally supplied painted a black square.** It is an
auto-trace of the PNG (711 paths), and the tracer converted the PNG's transparent corners
into four opaque `fill="#000000"` paths anchored at the canvas corners — so the mark showed
a black box on white *and* on the navy band. Those four paths were removed, coordinates
rounded from 6 decimals to 1, and per-path `opacity="1"`/`stroke="none"` stripped: 448 KB →
218 KB. The fix was written back to `public/twd-seal.svg` as well as to `app/icon.svg`, so
the source file is not left as a trap. **If the seal is ever re-traced, check the corners
first.**

*Caveat worth revisiting:* 218 KB is heavy for a favicon and is the floor for this trace —
the weight is 711 paths of near-identical blues (`#36367C`, `#363673`, `#333379`…), not
metadata. A properly drawn vector seal would be a few KB. If that ever arrives, replace
`app/icon.svg` and `public/twd-seal.svg` and consider switching `components/brand.tsx` off
the PNG too.

**Layout.** `PageShell` (`app/(app)/_components/page-shell.tsx`) owns page padding and
rhythm: `px-6 py-8 lg:px-8`, `space-y-6` between sections — that gap is the only vertical
rhythm a page gets. Widths: `wide` (max-w-7xl) for tables, `medium` (max-w-5xl) for detail
views, `narrow` (max-w-3xl) for forms. `PageHeader` renders back link, title, one line of
context and actions; `SectionHeading` titles a band within a page. Related fields group into
a `Card` per concern (`--card-spacing` = `--spacing(5)`), `sm:grid-cols-2`.

**Spacing scale.** One scale, used everywhere: `1.5` hairline (label→control), `2` tight,
`3` within a group, `5` between fields and inside cards, `6` between page sections, `10`
between columns of a definition list. Nothing else. Control heights: `h-9` default
(button/input/select), `h-8` `sm` for in-row controls, `h-10` `lg` for decisions.

**Type scale.** Applied, not just available:

| Role | Class |
|---|---|
| Page title (one `h1`) | `text-2xl font-semibold tracking-tight leading-tight text-balance` |
| Verdict / answer-first line | `text-3xl font-semibold tracking-tight` |
| Primary figure (the number under review) | `num text-4xl font-semibold tracking-tight` |
| Reference figure (the plan it is measured against) | `num text-2xl font-medium text-muted-foreground` |
| Section heading | `text-base font-semibold tracking-tight` |
| Card title | `CardTitle` |
| Body | `text-sm` (`leading-relaxed` for prose) |
| Secondary | `text-xs text-muted-foreground` |
| Label above a figure, table column header | `eyebrow` |

**Two utilities carry the numbers**, both defined in `app/globals.css`:
`eyebrow` (11px, 500, uppercase, `0.07em` tracking, muted) and `num` (Geist Mono,
`tabular-nums`, slashed zero). **Every number goes through `num`** — money, percentage,
variance, period key, date in a column. `TableHead` and `Th` already apply `eyebrow`; do not
restate it. Geist is wired via `--font-geist-sans`/`--font-geist-mono`; `--font-sans` must
point at those and never at itself.

**Alignment.** Text left, numbers right, no exceptions. Money always through `formatPeso`
(`₱1,250,000.00`), dates always through `formatDate` (`30 Nov 2026` — never `11/30/26`),
periods through `formatPeriod` (`Nov 2026`).

### Colour

**The institutional blue scale.** The client's supplied palette, unaltered, declared once in
`:root` as `--brand-*`. These seven values own **structure and identity**; everything else in
`globals.css` is derived from them or from the neutrals. Three of them cannot carry white
text at normal size, which is the single most important fact about this palette:

| Token | Hex | vs white | vs black | Role |
|---|---|---|---|---|
| `--brand-900` | `#001D39` | 17.01:1 | 1.23:1 | The header band. Nothing else. |
| `--brand-800` | `#0A4174` | 10.39:1 | 2.02:1 | `--primary` in light: buttons, links, active nav, actual-curve ink. |
| `--brand-600` | `#49769F` | 4.80:1 | 4.38:1 | `--ring`, planned-curve ink in light, **and `--switch-active`** — see the amendment below. |
| `--brand-500` | `#4E8EA2` | 3.67:1 | 5.71:1 | 🔴 Fails AA on white. Chart series 3+ only. Never text on a light surface. |
| `--brand-400` | `#6EA2B3` | 2.81:1 | 7.48:1 | 🔴 Fails AA on white. Planned-curve ink **in dark theme only**. |
| `--brand-300` | `#7BBDE8` | 2.04:1 | 10.29:1 | `--primary` and actual-curve ink **in dark theme**; focus ring on the navy band. |
| `--brand-200` | `#BDD8E9` | 1.48:1 | 14.16:1 | 🔴 Surface only, never text. Source of `--surface-selected`. |

Reach for a semantic token (`--primary`, `--ring`, `--chart-actual`) rather than a
`--brand-*` directly. The scale is the source; the semantic tokens are the interface, and
they are what makes the dark theme correct without a second set of decisions.

🟡 **Amendment to `--brand-600`'s role (was "strokes and rules only — not a fill under
white text").** It is now also `--switch-active`, the filled active segment of the
appearance switcher, carrying a white glyph at **4.60:1**. The original restriction was a
conservative style call rather than a contrast failure — brand-600 clears AA against white
at 4.80:1 and was never in the 🔴 group. It was relaxed for one specific reason: the
switcher must present **one** active colour on the navy band *and* on light paper *and* in
dark theme, and brand-600 is the only value in the palette that clears every floor in all
four contexts (`--brand-800` collapses to 1.77:1 on the band and 1.41:1 in dark; `--brand-300`
collapses to 1.81:1 on light paper). The restriction still stands everywhere else — do not
read this as permission to use brand-600 as a general button fill.

**The header band** (`--header`, the `header-band` utility) is the one saturated surface in
the product and the only place the institution asserts itself. It is **identical in light and
dark**, so it is measured once: label 16.05:1, secondary label 9.00:1, focus ring 8.33:1,
active nav label on its own fill **5.17:1** (corrected from 11.50:1, which measured the
label against the band rather than against the `--muted` fill it actually sits on; it still
clears AA). `header-band` works by **re-scoping the surface
tokens for its subtree** (`--background`, `--foreground`, `--muted`, `--border`, `--ring`),
so the nav, theme toggle and sign-out button render correctly on navy with no per-component
override. Add a control to the header and it inherits the right treatment for free.

**Neutrals.** Cool-tinted at hue 250, chroma 0.0015–0.012 — below a perceptible cast, but
enough that the greys belong to the same family as the blues rather than reading as a warm
paper the navy was dropped onto. (They were hue 80 warm before the branding pass; the blues
made that pairing look accidental.) `--card` sits *above* `--background` in lightness so a
card has presence without a shadow. 🔴 **A saturated blue is never a page background** —
this is a dense table application and `#BDD8E9` behind a column of figures costs legibility.

**`--border` vs `--input`.** `--border` is a decorative hairline: card edges, row rules,
dividers. It is not a control boundary, so WCAG 1.4.11's 3:1 does not apply and forcing it
there would put a grey cage around every table. `--input` **is** a control boundary — for a
text field with no fill of its own it is the only thing saying "type here" — so it clears
3:1 in both themes. That is a deliberate departure from the shadcn default, which fails.

**Status tokens.** One mapping, in `--status-*` in `app/globals.css`, applied only through
`StatusPill` (`components/status-pill.tsx`) — which is what `ProjectStatusBadge`,
`ReportStatusBadge`, `PeriodStateBadge`, `WorkflowTag` and the review trail all render. Tones:
`overdue` | `returned` | `ongoing` (submitted/pending) | `completed` (approved) | `neutral`
(draft/archived) | `quiet` (a fact that qualifies a row without being a status).

🔴 **Status is never blue.** The blue scale owns every structural surface in the product, so
a blue status pill stops reading as a status and starts reading as chrome. "Submitted / with
TWD" used to be `oklch(… 240)`, one hue-step from `--brand-800`; it is now **violet 300**.
Five hues — red, amber, violet, green, grey — told apart at a glance and still apart in
greyscale. Do not reintroduce a blue status.

Lightness is staggered by **severity**, so the ladder survives greyscale — overdue is the
darkest fill and darkest text in light theme, the brightest in dark. Fill luminance is
strictly monotonic in both themes (verified, not asserted): light 0.799 → 0.856 → 0.880 →
0.916 → 0.936; dark 0.0347 → 0.0275 → 0.0257 → 0.0188 → 0.0148.

| Pill | Light | Dark |
|---|---|---|
| overdue | 7.95:1 | 8.12:1 |
| returned | 6.99:1 | 8.64:1 |
| ongoing (violet) | 7.28:1 | 8.28:1 |
| completed | 6.36:1 | 8.26:1 |
| neutral (archived/draft) | 5.62:1 | 6.92:1 |

**Every shipped pair, measured — light / dark.** Body text on `background` 17.15 / 17.84, on
`card` 17.84 / 16.40. `muted-foreground` on `background` 5.61 / 8.18, on `card` 5.84 / 7.52,
on `muted` 5.19 / 6.26. `primary` as link text on `background` 9.95 / 9.39, on `card`
10.36 / 8.63; button label on `primary` 9.95 / 9.04. `secondary-foreground` on `secondary`
9.20 / 13.65. `accent-foreground` on `accent` 11.67 / 12.20. `foreground` on
`surface-selected` 14.63 / 12.41. `destructive` on `card` 6.50 / 6.34, on `background`
6.25 / 6.89. `ring` on `background` 4.60 / 6.23, on `card` 4.78 / 5.73. `input` on `card`
3.92 / 3.65, on `background` 3.77 / 3.97. `chart-actual` on `card` 10.36 / 8.63,
`chart-planned` on `card` 4.78 / 6.28. Header band as above. Status foregrounds as text on
`card` 6.89–9.80 / 9.54–11.55.

Everything clears AA — text at 4.5:1, strokes and control boundaries at 3:1. **If any token
changes, re-measure both themes and re-check the greyscale ladder.** The method is
straightforward oklch → sRGB → WCAG relative luminance; the ladder check is fill luminance
monotonic across the five status tones.

🔴 **Never green/red alone for variance direction.** ~8% of men have red-green colour
blindness and this system's users cannot be pre-screened. Direction is carried by the words
(`primaryMetricDelta` produces "8.00% behind plan"), reinforced by an `aria-hidden` ▲/▼/=
glyph, and only then by tone. `MetricDeltaText` (`components/metric-delta.tsx`) and
`VarianceFigure` are the only two places this is rendered.

**Motion.** Tokens in `@theme`: `--ease-out` `cubic-bezier(0.23,1,0.32,1)`, `--ease-in-out`
`cubic-bezier(0.77,0,0.175,1)`, `--ease-standard`; `--duration-press` 140ms, `--duration-fast`
120ms, `--duration-enter` 180ms, `--duration-exit` 120ms. Nothing exceeds 220ms; `transform`
and `opacity` only; `ease-out` for entrances; exits are faster than entrances. Declaring
`--ease-out` in `@theme` overrides Tailwind's weak built-in `ease-out` everywhere.

Motion exists in exactly four places, each earning it: **button press** (`scale(0.98)`,
140ms — confirms the control heard the click), **dialogs** (fade + `zoom-in-96`, enter 180ms
/ exit 120ms, origin centre because a modal belongs to the viewport not to a trigger),
**select popovers** (already origin-aware via `var(--transform-origin)`), and **hover/focus
colour changes** at 120ms.

**Deliberately NOT animated**, and this list is a decision, not an oversight: table rows,
dashboard figures, the S-curve (no draw-on — the GM checking variance before a board meeting
must never wait on a curve), page transitions between authenticated routes, status pill
appearance, the attention-tier rules, skeleton→content swap, the file drop zone's geometry.

Reduced motion is handled in **one** place — the `@media (prefers-reduced-motion: reduce)`
block in `app/globals.css`, which keeps colour and opacity transitions and removes every
transform and looping animation. No component repeats it. Tailwind v4 already wraps `hover:`
in `@media (hover: hover)`, so hover states need no extra gating.

**Theme.** Light and dark both render. `lib/theme.ts` is the one definition of how the
choice is stored, read and applied — **hand-rolled, no `next-themes`**; see the box below
for why. `color-scheme` is set alongside `.dark` so native controls, scrollbars and the
caret follow.

*Mechanism, in three parts:*

| Concern | Where it is solved |
|---|---|
| Storage | `localStorage["twd-theme"]`, holding the **choice** (`system`/`light`/`dark`), never the resolved appearance. Resolving at write time would silently strand a System user on whatever the OS happened to be that evening. |
| Flash of wrong theme | `THEME_BOOTSTRAP`, inlined in `<head>` by `app/layout.tsx`, runs before first paint and sets `.dark`, `color-scheme` **and** `data-theme-choice` on `<html>`. |
| Live OS following | `subscribeToTheme()` listens to `matchMedia('(prefers-color-scheme: dark)')` for the life of the control — not a one-shot read at load — plus `storage` for other tabs and a custom event for this one. |

🔴 **Two attributes on `<html>`, two different questions, and the distinction is
load-bearing.** `.dark` is the RESOLVED appearance and is what `@custom-variant dark` keys
off — "which palette am I painting with". `data-theme-choice` is the STORED CHOICE — "which
of the three did the user pick". System and Dark resolve to the same palette but must never
look the same in the control.

**Why no `next-themes`.** It solves exactly the three problems above, and all three were
already solved here before this change — the bootstrap, the `suppressHydrationWarning` on
`<html>`, and the `matchMedia` subscription. Adopting it would mean a second source of truth
for the storage key and the class application beside `lib/theme.ts`, rewriting the bootstrap
anyway to match its key, and — the real cost — wrapping the root layout in a client
`ThemeProvider`, pushing a `'use client'` boundary above the entire authenticated server
component tree for zero behavioural gain. It is the right library for a project that has not
solved this; it is a regression for one that has.

**The switcher is a segmented control: System · Light · Dark, all three visible.**
`components/theme-switcher.tsx`, used by the app shell (`surface="band"`) and the sign-in
screen (`surface="paper"`). It replaced a single icon that **cycled** the three states, which
hid both the current state and the available ones — it drew the same moon for "dark" and for
"system, which is currently dark", and reaching a named state could take two presses. Do not
regress it into a dropdown or a menu: both re-hide the options behind an interaction, which
is the fault being fixed.

🔴 **The selected state is drawn by CSS, not by React**, and this is what makes the control
correct rather than merely convenient. Both the indicator's position and the selected
segment's colour key off `html[data-theme-choice]`, which the bootstrap has already set
before anything renders. So the server-rendered markup — which cannot possibly know what
this browser stored — is **already correct in the first painted frame**, and hydration swaps
in ARIA and handlers without moving a pixel. Before hydration the control renders as an
`aria-hidden` presentational pill of identical geometry: it never announces a state it
cannot yet change, and there is no layout shift. A React-driven indicator would have to
guess, then visibly correct itself.

Semantics are a real radio group (`RadioGroup` + `Radio.Root` from `@base-ui/react`, already
this project's primitive library — **no new dependency**), so it is one Tab stop with
arrow-key movement between options. Targets are 44×44 on touch, stepping to 36px tall only
at `md`, where the band variant moves out of the mobile panel into the 64px header.
Selection is never colour alone: filled indicator **plus** border **plus** a heavier icon
stroke. The indicator slides on `transform` only, 180ms `ease-out`, and retargets rather
than queueing on rapid clicks; `prefers-reduced-motion` drops it to a jump via the one
global block in `globals.css`. The theme change itself is deliberately **not** animated —
cross-fading every surface at once looks sluggish and flickers on tables and the S-curve.

*Placement.* Desktop: in the header band beside sign-out — it changes how this browser
renders the record, not which record is read, so it belongs with the account controls, not
the navigation. 🔴 **Below `md` it is NOT on the closed band**: three 44px targets are 136px
wide, and at 375px the band already carries the seal, the institution's name and the nav
toggle, which owns the review count and must never be crowded. It goes in the mobile
navigation panel instead, at full touch size. It is also on `/login`, on the paper column —
appearance should be settable before signing in, and the navy panel is identity and takes no
controls.

🔴 **The active segment is ONE colour on every surface and in both themes**, declared once
on `.theme-switch` as `--switch-active` / `--switch-active-foreground` (`--brand-600` with a
white glyph) and **never overridden by a variant**. It is the same control doing the same
job in the header and on the sign-in screen; someone who learns it in one place must not
have to re-learn it in the other. Both tokens are deliberately theme-independent, like the
header band, so the active state is measured once. See the `--brand-600` amendment above for
why that value and no other.

*The variants differ only in what CANNOT be shared* — the track and the unselected glyph,
which have to answer to the surface underneath them. Values live in `app/globals.css` as
`.theme-switch--band` / `.theme-switch--paper`. The band variant sinks its track **below**
the band (`--header-well`) rather than lifting it toward white: lifting is what breaks the
unselected glyphs sitting on it (`--header-muted` on a 14%-white track measures 2.89:1
against a 4.5:1 floor), whereas sinking leaves every foreground with more contrast, not less.

Measured, both themes:

| Pair | Band | Paper light | Paper dark |
|---|---|---|---|
| Active glyph on indicator | 4.60:1 | 4.60:1 | 4.60:1 |
| Unselected glyph on track | 9.76:1 | 5.19:1 | 6.26:1 |
| Indicator vs track (the selection boundary) | 3.84:1 | 4.25:1 | 3.06:1 |
| Focus ring on track | 9.03:1 | 4.25:1 | 4.77:1 |
| Focus ring on surrounding surface | 8.33:1 | 4.60:1 | 6.23:1 |

The two tightest figures — 4.60:1 for the glyph and 3.06:1 for the boundary in dark theme —
are the price of a single shared active colour, and both clear their floors. **If either
token changes, re-measure all four contexts, not one.**

🔴 **The switcher's focus ring is full-opacity `--ring`, not the `ring-ring/50` used
everywhere else**, and it is drawn *outside* the segment (`outline-offset: 1px`) so it lands
on the track rather than on the indicator, which it would be invisible against (`--ring` on
`--primary` is 1.5–2.2:1). The reason for full opacity is a **pre-existing defect elsewhere
in the app**: `ring-ring/50` measures **1.62:1 on `--muted`** and **1.64:1 on `--background`**
in light theme, against WCAG 1.4.11's 3:1 for a focus indicator. That affects every
`focus-visible:ring-3 focus-visible:ring-ring/50` in the codebase and was left unchanged
here — fixing it is a design change of its own that requires re-measuring every component.

**States.** Empty states explain the concept and offer the primary action, and distinguish
"nothing exists yet" from "nothing matches this filter". ~~Loading states are skeletons that
mirror the final layout (`loading.tsx` per route), never spinners — when a control height or
table metric changes, update the matching skeleton in the same edit.~~ **Superseded: every
`loading.tsx` in the app now renders `BrandedLoader` — one treatment on every route and for
every role.** See *Loading* below for the rule and the trade that was accepted. A consequence
worth knowing: skeletons no longer need updating when a control height or table metric
changes, which removes a standing maintenance obligation but also removes the layout
stability they bought. Field-level validation renders under the offending control via
`Field`; whole-form failures use `FormAlert` (`components/form-alert.tsx`); only
authorization failures throw.

**Tables.** Hand-built data tables go through `DataTable` / `Th` / `Td` / `RowTh`
(`components/data-table.tsx`) — one wrapper, one header treatment, one row height, `<th
scope="row">` for the thing the row is about. The shadcn `Table` primitive remains for
anything simple enough to use it.

**Accessibility.** Real `<label>`s, `aria-invalid` on rejected inputs, `role="alert"` on
errors, `aria-current` on active navigation, visible `focus-visible:ring-3` on every
interactive element, skip link in the shell, `<caption class="sr-only">` on data tables.
`Field` wires `aria-describedby` to its hint and error automatically for a single-element
child; a composed control uses the exported `describedBy()` so there is one convention.
Light-theme `--muted-foreground` is darkened from the shadcn default to clear AA on muted
surfaces — do not revert it.

### Responsive

⚠️ **This supersedes the previous rule ("1280px and above is the design target; mobile is not
a target for admin screens"). Every screen must now work on every device, 320px up.** But
"works on mobile" is not "the desktop layout, squeezed" — a data-dense screen gets a
deliberate small-screen design.

**Breakpoints are Tailwind's defaults, unchanged.** No custom screens, no media-query soup.
What each one means here:

| Token | Width | What changes |
|---|---|---|
| *(base)* | 320–639 | The phone. One column. Tables are card lists. Page gutter 16px. |
| `sm` | ≥ 640 | Large phone / phone landscape. Side-by-side figure pairs return; page gutter 24px; the S-curve stops scrolling. |
| `md` | ≥ 768 | **Tablet — the table breakpoint.** `DataTable` appears, `RecordCardList` disappears, the desktop nav replaces the hamburger, the baseline grid returns. |
| `lg` | ≥ 1024 | Laptop. Page gutter 32px; login splits into two panels; the header shows the signed-in identity block. |
| `xl` | ≥ 1280 | The density the tables were designed at. |

**Mobile-first, always.** The un-prefixed class is the phone; breakpoint prefixes only ever
add. A `md:hidden` that undoes a desktop-first rule is a bug in this codebase.

**The table contract.** Below `md` every data table becomes a list of `RecordCard`
(`components/data-table.tsx`); at `md` and above the `DataTable` renders. **A screen that
renders one must render the other** — they are two shapes of the same records, and
`DataTable` is `hidden md:block` while `RecordCardList` is `md:hidden`, so exactly one is
visible at any width. Applied to the portfolio, the review queue (both halves), the reports
inbox, the project registry and the period table, so they stay one product.

🔴 **Not horizontal scroll, and not priority columns.** Both hide the last columns, and in
this product the last columns — variance, reporting state, status — are the answer the
reader came for. The one legitimate horizontal scroller is the S-curve, because what scrolls
there is a continuous time axis rather than a set of columns.

**Per-screen strategy.**

- **Shell** — `MobileNav` (`app/(app)/_components/mobile-nav.tsx`) below `md`: a disclosure,
  not a modal, so there is no focus trap or scroll lock to get wrong. 🔴 The review count
  rides on the closed hamburger and in its accessible name, because a report awaiting the
  GM must never be invisible at any width. The signed-in name, role and org move into the
  panel rather than being dropped.
- **S-curve** — scrolls, does not shrink. Scaled to 375px its 11px labels render at ~5px.
  Below `sm` it keeps its drawn width inside a focusable `overflow-x-auto`; the period table
  beneath is the full text alternative.
- **Submission form** — one column throughout. The planned-vs-entered comparison stacks with
  a horizontal rule instead of a vertical one and stays the loudest thing on the screen.
  Input is 48px tall and `text-xl`. The action bar's gutters track `PageShell`'s and it
  carries `pb-safe`. 🔴 Below `sm` "Cancel" leaves the bar — three controls need ~333px and a
  320px device has 288 — leaving Save draft and Submit to TWD the full row; the back link at
  the top of the page is the escape.
- **Baseline editor** — 🔴 **the honest one.** Below `md` the grid becomes one stacked block
  per period, full-width 48px input, fill-down intact. It *works* on a phone. It is not
  *good* on a phone and the screen says so in a visible note: a phone cannot show the curve
  and the figure being typed at once, and the paste-a-column path — the thing that turns
  twenty minutes into one — has no phone equivalent. Admins are a desktop audience a few
  times a year; that is the right trade, stated rather than hidden.
- **Review decision** — stacked at 375px with **40px of dead space** between Return and
  Approve (up from the desktop 24px) and full-width 48px triggers. One of the two outcomes
  is irreversible and the GM is deciding one-handed. The confirmation dialogs are unchanged.
- **Attachments** — `accept` already includes `image/jpeg|png|webp`, so a phone's picker
  offers Take Photo alongside the file browser. `capture` is deliberately **not** set: it
  would force the camera and remove the file-picker option.

**Mobile fundamentals.** `viewport-fit=cover` in `app/layout.tsx` (and no `maximumScale` —
capping zoom fails WCAG 1.4.4). `pb-safe` / `px-safe` utilities for anything pinned to an
edge. Touch targets ≥ 44px. Inputs are `text-base` below `md`, which is what stops iOS
Safari zooming on focus — **do not drop `Input` to `text-sm` at the base breakpoint.**
Tailwind already wraps `hover:` in `@media (hover: hover)`, so hover is never the only
affordance. `min-h-dvh` rather than `min-h-screen` on full-height layouts.

### Login page

Split at `lg`, stacked below it. Left: the institution on the same `header-band` navy the
signed-in header uses, so the first screen and every screen after it are one system. Right:
the form on plain paper — legibility of the fields beats visual interest, so the identity
panel never sits behind the inputs. Below `lg` the navy becomes a compact strip *above* the
form; it never disappears, because an auditor on a phone still has to know whose system this
is before typing. No photography, no gradient, no feature list. One entrance animation
(`animate-in fade-in slide-in-from-bottom-2`, 180ms, `ease-out`) on the form column only.

### Password recovery screens

Three single-purpose routes, `components/auth-screen.tsx` for all of them.

**Not the sign-in split, and not a dialog.** `/login` earns a 50/50 institutional panel:
it is where someone decides whether they are in the right system at all. These three are
transactional — one field, one button, one sentence — so the institution keeps a compact
navy `header-band` strip across the top at **every** width and the work sits centred
beneath it. 🔴 The seal and the District's name are on the 320px layout too, and that is
not decoration: a recovery link is the one screen in this product reached from an
**email**, which is exactly what a phishing page imitates. A page asking a General Manager
to type a new password with nothing on it to say whose system it is teaches the habit that
gets him harvested later.

🔴 **Each step has a real URL. Never regress this into a modal on the sign-in page** — the
link arrives by email and opens in a fresh browser context, often on another device, and a
dialog cannot be the destination of anything in an inbox.

**The entry point** is `Forgot password?`, right-aligned on the password **label's own
row** (`Field`'s new `action` prop) — where the eye already is when the password will not
come to mind, and not between the input and its own error message. The sign-in failure
sentence was tightened at the same time: it used to end "ask a Tanauan Water District
administrator to reset your account", which now sends people out of the product to solve
something the screen solves. It still says one thing for all four causes.

**A checklist, never a strength meter.** A percentage bar claims a measurement nobody is
making. `PASSWORD_RULES` is four rules led by length (NIST SP 800-63B: length is what
matters, composition rules produce `Password1!`). Mobile answer: **one column at every
width** — there is no grid to overflow, the icon is a fixed 16px `shrink-0`, and the
longest label sits inside one line at 320px. 🔴 The list is **not** a live region — that
would fire on every keystroke and talk over the character echo — so a single sr-only
status line carries "*n* of 4 requirements met" and changes only when the count does.
Confirm validates on **blur**; the submit button is gated from the first keystroke and
**says why it is disabled**, wired through `aria-describedby`.

**Measured, light / dark** (same oklch → sRGB → WCAG method as above; the shared pairs
reproduce §10's existing figures exactly). Panel heading on card 17.84 / 16.40, body
5.84 / 7.52, success icon 6.89 / 9.54, pre-exchange icon 10.36 / 8.63. Dead-link panel on
the **full-strength** `--status-returned` fill — never a tint, because an `/60` composites
against whatever is behind it and stops being a measurable property of the token —
heading 15.44 / 12.60, body 5.05 / 5.78, icon 6.99 / 8.64. Checklist on background: met
label 17.15 / 17.84, unmet 5.61 / 8.18, tick 6.63 / 10.38. `Forgot password?` 9.95 / 9.39
on background, 10.36 / 8.63 on card. Submit label on primary 9.95 / 9.39. Band label
16.05, sub-label 9.00 (identical in both themes). Boundaries and rings: input 3.77 / 3.97
on background, 3.92 / 3.65 on card; ring 4.60 / 6.23 on background, 4.78 / 5.73 on card,
4.14 / 4.40 on the returned fill. FormAlert 6.25 / 6.89. **Everything clears AA — text
4.5:1, boundaries 3:1 — in both themes, and System resolves to one of the two.**

**Sign out asks first.** `SignOutButton` opens the same confirmation dialog used for
archiving a project, approving/returning a report and removing an attachment — one
primitive, one shape, safe option on the left worded as an action ("Stay signed in") rather
than a dismissal. It is not ceremony: the control sits inches from the nav on every screen
and inside the mobile nav panel, and an SLW submitter is usually part-way through the one
report they file each month, held in React state until "Save draft" is pressed. The dialog
names that specific loss and reassures about what is *not* lost. Both buttons render inside
the `<form>` so `useFormStatus` governs both — the cancel button disables itself while the
sign-out is in flight rather than offering an escape that no longer exists.

**Footer.** `app/(app)/_components/app-footer.tsx`. A footer here is for ATTRIBUTION, not
navigation — the header already navigates, and there is no public content to link to, so
there are no links at all (an outbound link from a government record system is also a
referrer leak). Three bands: seal + institution + what the system holds; a definition list
of the product's three actual rules (who files, who decides, what makes a figure official);
then a hairline with the ownership and attributability statement. It should read like the
foot of a printed statement — someone printing a screen for a board folder needs the
institution on the page.

**Loading — one treatment, every route, every role.** All ten `loading.tsx` files render
`components/branded-loader.tsx`: the eight route skeletons were replaced, plus
`app/(app)/loading.tsx` for the forms and `app/loading.tsx` for the pre-shell hop through
`/` and `/login`. 🔴 This was a deliberate trade and the losing side should be stated: a
skeleton conveys the shape of what is coming and holds the layout still, which a centred
indicator cannot. It was made for consistency — a user never has to work out whether a
half-drawn screen is loading or broken — and the skeletons are recoverable from git if that
proves wrong in use. **Do not reintroduce a skeleton on one route alone**; the value here is
that every route matches. Labels are route-specific ("Loading the review queue…") while the
visual is identical. `loading.tsx` is a route boundary resolved before any query runs and
before `getCurrentUser()`, so ADMIN, GM, SLW_SUBMITTER and TWD_VIEWER all get the same
thing on the same routes — there is no per-role loading state and none should be added. The District's seal sits centred and **static**; a single ring
sweeps around it at 1.1s linear, `transform` only. This is the one looping animation in the
product and it earns it: an indicator that does not move cannot be told apart from a frozen
page. The seal never rotates — it carries the District's name, and a spinning government
seal is undignified as well as unreadable. The ring has a visible static gap so it still
reads as a progress ring once `prefers-reduced-motion` neutralises the sweep.

### Register / edit project

**Location is a searchable list, not free text** (`_components/location-select.tsx`, Base UI
Combobox, `filter={null}` because `matchesBarangay` does the filtering — Base UI's own
matcher is contiguous and drops multi-term hits like "pob 3"). The 48 barangays live in
`lib/tanauan.ts`; matching folds accents and is order-independent. 🔴 A stored value not in
the list — the registry already holds "Brgy.Ople, Tanauan City Batangas" and "Brgy. Bsu" —
is kept as a labelled legacy option and posted back unchanged, so opening an old project
never silently rewrites its location. The posted field is still a plain string under
`location`; `lib/server/projects/schema.ts` is untouched.

**Dates use a hand-built calendar** (`_components/date-field.tsx` + `lib/calendar.ts`),
because `<input type="date">` delegates its picker to the OS and cannot show *why* a day is
unselectable. No new dependency: grid maths is ours, the popup is Base UI's Popover — the
same call made for the S-curve.

🔴 **`lib/calendar.ts` works in "YYYY-MM-DD" strings and never in `Date`.** The rest of the
product stores UTC midnight, and `new Date().toISOString().slice(0,10)` — which is what
`toDateInputValue` does, correctly, for the UTC dates it is given — returns **yesterday** for
a user in Manila before 08:00. `todayIso()` reads the local wall clock instead. "Today" is
also resolved on the *client* after mount, never during render, because the deploy runtime is
UTC; a server-rendered today would be wrong by a day for every Philippine user.

🔴 **The past-date floor is a UI affordance, not a data rule.** It is deliberately not
enforced in the schema: the registry holds projects starting in 2005 and an admin must be
able to open and re-save them. `DateField` therefore relaxes its floor to whatever value the
field already holds — verified: on a 2005 project, 14 Jul 2005 is selectable and 13 Jul is
not. **If TWD ever needs to register a project that started last month, remove `minIso` from
the start-date field** — that one prop is the whole rule.

**Field alignment.** `Field` takes a `subgrid` prop: two Fields side by side each laid
themselves out, so a column without a hint put its control on a different baseline from its
neighbour. With `subgrid` both share the parent's row track (`grid-rows-subgrid`), so labels,
controls and errors line up whatever the copy does. The parent must declare four rows.

**Password reveal.** `app/login/_components/password-input.tsx` — an eye toggle inside the
password field. NIST SP 800-63B says verifiers SHOULD allow the secret to be displayed while
being typed; hiding it unconditionally makes people pick shorter passwords, not safer ones.
Non-obvious requirements, all of which have a failure mode behind them: the `type` flips on
**one element that is never remounted** (remounting loses the value and breaks password
managers); `autoComplete="current-password"` stays in both states; the trigger is
`type="button"` (a bare button in a form submits it); focus and caret are restored in a
**`useLayoutEffect` keyed on the visible state, never `requestAnimationFrame`** — rAF races
React's commit and the type change then clears the selection, which is exactly the bug the
first version shipped with; and Edge's native `::-ms-reveal` is suppressed in `globals.css`
so there are not two eyes. The button is 44×44 and its state is announced through a live
region, because an icon swap is silent to a screen reader.

🔴 **Sign-in failures are deliberately indistinguishable.** Wrong password, no such account,
unconfirmed, deactivated — one sentence for all four. Distinguishing them turns the form into
an oracle for "does gm@tanauanwd.gov.ph exist?". Only rate-limiting and loss of connectivity
get their own message, because neither says anything about the account. A previous revision
regressed this by giving "Email not confirmed" its own text; see the comment in
`app/login/page.tsx`.

---

## 11. How to respond in this repo

- **One module at a time.** Finish and verify project registry before starting submission.
  Do not emit five features in one response.
- **Lead with the most critical issue**, then the rest.
- **Rate problems** 🔴 CRITICAL (security, data loss, cross-org leak) / 🟡 CONCERN (design or
  maintainability) / 🟢 MINOR (style, naming).
- **Challenge flawed premises.** If a request would break §7, say so first and propose the
  correct approach instead of implementing it quietly.
- **Admit uncertainty on version-specific APIs.** Next 16, Prisma 7, Tailwind 4 and Base UI
  all changed recently. Read `node_modules/next/dist/docs/` or the installed package before
  writing; say "unverified" rather than guessing.
- **No placeholder code, no invented APIs, no TODO stubs** presented as finished work. If
  something is blocked on an open question in §8, say which one.
