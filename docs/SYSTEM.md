> **Current document-management workflow — 2026-10-11.** Progress Updates is retired from active UI, routes and mutations. Admin manages projects; Admin and GM upload and describe documents. The dashboard shows projects, logical documents, recent successful uploads and configured category counts. Historical reports/evidence remain read-only. See [the implementation and verification report](document-management-redesign-2026-10-11.md). Older progress-workflow sections below are retained historical documentation, not current behavior.

> **Approved architecture update — 2026-10-11.** This repository now implements the internal TWD GM/Admin workflow described in [the deployment and migration guide](internal-repository-deployment.md). Admin explicitly publishes official updates; GM monitors and retains account management/archive rights. Historical SLW/viewer accounts and old review/evidence records are retained without operational access. Files belong to the dedicated PC backend. Existing Supabase Auth/PostgreSQL hosting remains. The older workflow descriptions below are historical context and do not override the approved internal architecture. Production cutover has not been performed.

> **Local database and sign-in — 2026-10-19.** Sign-in no longer uses Supabase. Accounts sign in with a password stored as a scrypt hash in this application's own PostgreSQL database; a signed-in browser holds a random session token whose hash is in `user_sessions`. New and forgotten passwords are set with one-time codes that an administrator or the General Manager issues on the Accounts screen and hands over in person — nothing is e-mailed, so Resend is no longer needed. The database itself moves from Supabase onto the office server with `npm run db:move-to-local` ([runbook](../deploy/README.md) §10), which has been rehearsed but not yet run on the live data. Sections below that describe Supabase Auth, e-mailed links, the recovery cookie or Supabase Storage describe the retired design.

# TWD–SLW Project Monitoring — System Documentation

**Status:** in development · **Last verified against the code:** 2026-09-10

This document describes what the system *is*: what it does, how it is put together, what it
is built with, and what each module owns. It is written for a person — a developer joining
the project, a reviewer, or the District's own staff — and it is kept factual.

> **Related documents.** `CLAUDE.md` at the repository root is the working brief: standing
> rules, decision history, and the reasoning behind choices that look surprising. It is
> longer and denser than this file on purpose. `docs/user-provisioning-setup.md` covers the
> Supabase dashboard configuration the invitation flow needs. **Where this document and the
> code disagree, the code is right** — fix the document.

---

## 1. About the system

### The problem

**Tanauan Water District (TWD)** is a government water district in Batangas, Philippines.
**South Luzon Water (SLW)** — a Manila Water Philippine Ventures subsidiary — is TWD's
joint-venture partner, carrying out water infrastructure capital projects in TWD's service
area: pipe replacement, treatment facilities, service connections.

Today SLW reports progress by sending files office-to-office. TWD checks them by hand. The
consequences are ordinary and expensive:

- No visibility between submissions — TWD learns a project has slipped when the next file arrives.
- Version confusion — no single answer to "which figure is current?"
- No record of who submitted or approved what.
- The General Manager compiles board and transparency reports out of those files manually.

### What this system does

SLW files structured progress reports here. TWD monitors, reviews, approves, and exports
them, with a complete audit trail. Concretely:

| | |
|---|---|
| **SLW** | Files a progress report for a project and a reporting period, attaches evidence, submits it. |
| **TWD's General Manager** | Reviews each submission and either approves it or returns it with comments. |
| **TWD's administrator** | Registers projects and their planned baselines, and issues accounts. |
| **TWD's staff** | Read the approved record. |
| **The system** | Records every one of those acts permanently, against the person who performed it. |

The central idea the whole design serves: **a figure is not a record until the General
Manager approves it, and once approved it is never edited.** Corrections are filed as new
revisions that name the report they replace, so the original and the correction both remain
on the record. That is what makes the output usable for a board paper, for LWUA, and for
public transparency disclosure.

### Scope boundary

🔴 **This is not a multi-tenant SaaS product.** There are exactly two organisations, TWD and
SLW, and there always will be. There is no org provisioning, no billing, no subdomains, no
tenant onboarding, and none should be added. One developer builds and maintains it, so the
governing preference throughout is the simplest thing that satisfies the security rules.

### Open questions

Four things the client has not yet answered. Code that depends on one of them should not be
written on a guess:

1. **Reporting period** — monthly, quarterly, or per-milestone? The `period` column is a
   string like `"2026-08"`, which assumes monthly. `lib/periods.ts` is the only module that
   makes that assumption, so it is the one place a change would land.
2. **What is actually in SLW's current report file** — the real fields have never been seen.
3. **Must the export match an existing official layout** (a board or transparency template)?
4. **Has SLW formally agreed to use the portal** — this decides whether the administrator's
   encode-on-behalf path is a fallback or the primary flow.

---

## 2. Tech stack

Versions are the ones actually installed, from `package.json`.

### Runtime and framework

| Package | Version | Role |
|---|---|---|
| `next` | 16.2.12 | App Router, Server Components, Server Actions. |
| `react` / `react-dom` | 19.2.4 | |
| `typescript` | 5 | Strict throughout; `@/*` is aliased to the repository root. |

### Data

| Package | Version | Role |
|---|---|---|
| `prisma` / `@prisma/client` | 7.9.1 | Schema, migrations, query builder. |
| `@prisma/adapter-pg` | 7.9.1 | Driver adapter — **required** in Prisma 7 for SQL. |
| `pg` | 8 | PostgreSQL driver underneath the adapter. |
| `zod` | 4.4.3 | Input validation in `lib/server/*/schema.ts`. |

### Platform

| Package | Version | Role |
|---|---|---|
| `@supabase/supabase-js` | 2 | Auth (GoTrue) and Storage. |
| `@supabase/ssr` | 0.12.4 | Cookie-based session handling for browser, server and proxy. |

Supabase supplies **PostgreSQL, authentication and file storage**. It is not used as a data
API: all business reads and writes go through Prisma.

### Interface

| Package | Version | Role |
|---|---|---|
| `tailwindcss` | 4 | CSS-first — the theme lives in `app/globals.css`, there is no `tailwind.config.*`. |
| `@base-ui/react` | 1.6 | Headless primitives. |
| `shadcn` | 4 | Generator for `components/ui/*`, configured with `style: "base-nova"`. |
| `lucide-react` | 1.28 | Icons. |
| `class-variance-authority`, `clsx`, `tailwind-merge` | | Class composition. |

🔴 **shadcn here is built on Base UI, not Radix.** Copy-pasted Radix-based shadcn snippets
will not compile.

### Tooling

`vitest` 4 for both test suites, `eslint` 9 with `eslint-config-next`, `dotenv` / `dotenv-cli`
for loading `.env.local` outside Next.

### Deliberately not installed

No charting library — the S-curve is hand-built SVG in a server component. No date-picker
library — the calendar is hand-built on Base UI's Popover. No `next-themes` — theming is
`lib/theme.ts`, because adopting it would push a client boundary above the entire
authenticated server-component tree. Each of these is a considered choice, recorded in
`CLAUDE.md` §10; none is an oversight.

### Version-specific things that will surprise you

- **Middleware is called Proxy in Next 16.** The file is `proxy.ts` at the repository root
  and exports `proxy`. Do not create `middleware.ts`.
- **`cookies()` and `headers()` are async.**
- **Dev runs on Webpack**, not Turbopack: `npm run dev` is `next dev --webpack`. Keep the flag.
- **The datasource URL lives in `prisma.config.ts`**, not in `schema.prisma`. The CLI uses
  `DIRECT_URL` (port 5432, non-pooled) because migrations must not run through the pooler;
  the application uses `DATABASE_URL` (the pooler, port 6543).
- **`Decimal` columns come back as Prisma `Decimal` objects**, not numbers. Convert at the
  server boundary before passing to a client component.
- **Raw SQL must quote camelCase identifiers** — columns are camelCase, tables are snake_case.
- **Server Action bodies default to 1 MB.** `next.config.ts` raises the limit, deriving it
  from the attachment size constant so the two cannot drift.

---

## 3. System architecture

### 3.1 Shape

A single Next.js application. Server Components read data directly; Server Actions perform
mutations. There is no separate API tier and no client-side data fetching for business data.

```
Browser
   │
   ▼
proxy.ts ─────────────► refreshes the Supabase session cookie
   │                     enforces the account-state boundary
   ▼
app/  ── Server Components ──► lib/server/<feature>/queries.ts ──┐
      └─ Server Actions ─────► lib/server/<feature>/actions.ts ──┤
                                                                 ▼
                                              lib/prisma.ts ──► PostgreSQL (Supabase)
                                              lib/supabase/ ──► Auth (GoTrue) · Storage
```

Everything that touches the database, a secret, or an authorization decision lives under
`lib/server/`, and every file there begins with `import 'server-only'`.

### 3.2 The security model — three independent layers

🔴 **All three are always required. No one of them is trusted alone.**

**(a) The proxy — a network boundary, not authorization.** `proxy.ts` delegates to
`lib/supabase/proxy.ts`, which refreshes the session cookie and then applies three checks on
every authenticated request:

1. A live **password-recovery or invitation session** is confined to its own screen and
   bounced there from everywhere else, `/login` included.
2. **No profile row** for the authenticated user → global sign-out, redirect to
   `/login?session=unknown-account`. This contains the orphan a failed provisioning write
   could leave.
3. **Status is not `ACTIVE`** → global sign-out, redirect to `/login?session=inactive-account`.
   This makes a deactivation take effect within one request even if session revocation was missed.

This runs Prisma inside the proxy, which is possible because Next 16's proxy defaults to the
Node.js runtime. 🔴 A database failure here **fails open** and lets `getCurrentUser()` decide
— a connection blip must not sign out the whole District.

**(b) Server-side authorization — the real boundary.** Every server action and every
server-side data function calls `getCurrentUser()` and then checks role and organisation.
Server Actions are reachable by direct POST, not only through the product's own UI, so each
one authorizes itself. **The UI hiding a button is never a control.**

**(c) Row Level Security at the database.** RLS is enabled on all eight public tables and on
`storage.objects`, with **zero policies** — deny-all for the publishable key that reaches the
browser. Prisma connects as the `postgres` role and bypasses RLS by design; authorization is
decided in server code, in one place, rather than being reimplemented in SQL.

Enabling RLS is checked in as migration `20260804080233_enable_rls`, so the posture is
reproducible from this repository. There are no policies to check in because deny-all *is*
the intended posture.

### 3.3 Authorization

Two small guards in `lib/authz.ts` — `assertRole` and `assertSameOrg` — plus two policy
modules that are the single source of truth for a right:

| Module | Decides | Client-safe |
|---|---|---|
| `lib/user-provisioning/policy.ts` | Which roles a role may issue (`ROLE_ASSIGNMENT_MATRIX`), and which organisation types it may reach into. | Yes |
| `lib/project-lifecycle.ts` | Who may archive or restore a project (`PROJECT_LIFECYCLE_ROLES`). | Yes |

🔴 **These are the only places those rights are decided.** There is no literal role
comparison for them in an action, a dialog, a table row, or a navigation link. Both modules
are pure and free of database and secret imports, so the same definition renders the UI and
guards the server without shipping authorization code to the browser.

**Cross-organisation isolation** is enforced in the `where` clause of every query, never by
fetching and then filtering in JavaScript. There is no `orgId` column on `Project` or
`ProgressReport`; scoping goes through `submittedBy.orgId` and `createdBy.orgId`.

### 3.4 Roles

| Role | Org | May do |
|---|---|---|
| `SLW_SUBMITTER` | SLW | Create and edit drafts, submit, resubmit returned reports. Sees **only** SLW's own data. |
| `GM` | TWD | Sees everything. Approves or returns with comments. Exports. Manages accounts. Archives and restores projects. |
| `TWD_VIEWER` | TWD | Read-only, and **approved data only**. |
| `ADMIN` | TWD | Registers projects and baselines, manages accounts, archives and restores. Encodes on behalf of SLW when SLW cannot submit. |

A role alone never admits anyone: an account also has a **status**
(`PENDING_ACTIVATION` · `ACTIVE` · `DEACTIVATED`), checked in the proxy and again in
`getCurrentUser()`.

🟡 **The GM provisions accounts and archives projects on the same terms as ADMIN** — TWD's
decisions of 2026-08-06 and 2026-09-10. That deliberately gives up a separation of duties:
one person can issue an SLW account, file a report through it, and approve that report.
What remains is **detection, not prevention** — every step writes an audit row naming the
actor. ADMIN remains the only role that registers a project or edits a baseline, because
those two acts are not reversible and archiving is.

### 3.5 The workflow

The state machine on `ProgressReport.status`:

```
DRAFT ──submit──▶ SUBMITTED ──approve──▶ APPROVED   (terminal, immutable)
                     │  ▲
                  return  └──resubmit──┐
                     ▼                 │
                  RETURNED ────────────┘
```

1. An `ADMIN` registers a `Project` and its monthly `ProjectTarget` baselines (planned %).
2. An `SLW_SUBMITTER` starts a report for a project and period → `DRAFT`.
3. They attach files and submit → `SUBMITTED`, `submittedAt` set.
4. The `GM` approves (→ `APPROVED`) or returns with comments (→ `RETURNED`). **Comments are
   mandatory on a return**, in the action and in a database constraint.
5. A returned report is corrected and resubmitted. The loop repeats until approved.
6. An `APPROVED` report is **never edited**. A correction is a new row with `revisionNo + 1`
   and `supersedesId` pointing at the report it replaces.
7. Every step writes an `ActivityLog` row.

A decision is applied as an `updateMany` conditional on `status = SUBMITTED`, together with
the `ReviewAction` and the `ActivityLog` row, in **one transaction** — so two concurrent
approvals produce exactly one review action.

### 3.6 Data model

Eight models. Prisma model → PostgreSQL table via `@@map`.

| Model | Table | Holds |
|---|---|---|
| `Organization` | `organizations` | TWD and SLW. |
| `User` | `users` | Profile row. `id` **is** the Supabase auth user id — set explicitly, never generated. |
| `Project` | `projects` | One contracted work item: budget, contractor, schedule, status. |
| `ProjectTarget` | `project_targets` | The planned baseline: cumulative planned % per period. |
| `ProgressReport` | `progress_reports` | One filing for a project and period. |
| `Attachment` | `attachments` | Evidence metadata; the file itself is in Storage. |
| `ReviewAction` | `review_actions` | Append-only record of every approve and return. |
| `ActivityLog` | `activity_logs` | Append-only audit trail for the whole system. |

Six enums: `OrgType`, `UserRole`, `UserStatus`, `ProjectStatus`, `ReportStatus`,
`ReviewActionType`.

**Constraints that live in the database, not only in application code:**

- Unique: `users.email`; a **functional unique index on `lower(email)`** (Prisma cannot
  express it, so it exists only in the migration); `project_targets(projectId, period)`;
  `progress_reports(projectId, period, revisionNo)`.
- Check: percentages constrained to 0–100 on both `progress_reports."actualPercentage"` and
  `project_targets."plannedPercentage"`; comments required on a `RETURN` review action.
- Foreign keys are `ON DELETE RESTRICT` except `attachments.reportId` (`CASCADE`) and
  `progress_reports.supersedesId` (`SET NULL`).

🔴 **Nothing is ever hard-deleted.** A project leaves the active registry via
`status = ARCHIVED`, and an account via `status = DEACTIVATED`. Both are reversible.

### 3.7 Audit

Every state change writes an `ActivityLog` row **in the same transaction as the change**, so
a change cannot exist without its record. Each row carries the actor (`userId`), their
organisation, the entity type and id, the action, and an optional client IP.

🟡 **One deliberate exception.** A password change happens in `auth.users` through GoTrue's
HTTP API, not through the Prisma connection, so the change and its audit row cannot share a
transaction. The row is written immediately after the change and before the sign-out, and a
failure to write it is not swallowed.

### 3.8 File storage

Attachments live in a **private** Supabase Storage bucket, `report-attachments`, at
`{orgId}/{projectId}/{reportId}/{attachmentId}{ext}`.

- The client's filename is **display metadata only** and never reaches a storage path; the
  extension is derived from the validated MIME type.
- Type and size are validated server-side against an allowlist and a size cap.
- Downloads go through `app/attachments/[id]/route.ts`, which authorizes against the parent
  report and then redirects to a **60-second signed URL**. No storage path is ever rendered
  into HTML.
- Write ordering is chosen so any failure leaves an inert blob rather than a broken row:
  upload is storage → database with a compensating delete; removal is database → storage.
- Evidence freezes exactly when the figures do — both attachment actions call the same
  `canEditReport` definition the report editor uses.

---

## 4. System modules

Eight modules are built. Each keeps its server code in one folder, `lib/server/<feature>/`,
and its screens in one route subtree.

### Module 1 — Project registry
`app/(app)/projects/` · `lib/server/projects/`

Registering, editing, archiving and restoring projects and their planned baselines. Editing
rules are deliberate: descriptive fields, budget and dates stay editable once reports exist
(and date changes preserve the original dates on the record), but **the planned baseline
locks the moment a report exists** — it is the basis every actual is measured against.
Archiving is reversible; `unarchiveProject` restores a project to the status it actually
held, read back from its own audit trail.

### Module 2 — Report submission
`app/(app)/reports/` · `lib/server/reports/`

The SLW inbox, the draft editor, submission with confirmation, returned-report handling, and
the administrator's encode-on-behalf fallback.

Two details worth knowing. **Choosing a period persists the draft immediately**, via a POST
rather than a link — Next prefetches `<Link>` targets, and a prefetched GET that creates rows
would mint drafts from a hover. And the reported fields are declared once in
`lib/report-fields.ts`; the form, the validation and the display all read from that one list.

### Module 3 — GM review
`app/(app)/review/` · `lib/server/review/`

The queue of submitted reports and the decision screen. Only a `GM` approves or returns.
Return comments are mandatory in the action *and* in the database. `TWD_VIEWER` sees
`APPROVED` reports only — a viewer reads the record, and a report is only a record once
approved.

### Module 4 — Monitoring dashboard
`app/(app)/dashboard/` · `lib/server/dashboard/`

Portfolio view and per-project drill-down. Reads only — this module adds no mutation.

All the rules live in `lib/monitoring.ts`: variance, overdue detection, the S-curve, and the
ordering that decides what needs attention. Defining them once means the review screen and
the dashboard cannot disagree about a figure.

🔴 **Every figure comes from an `APPROVED` report.** Unapproved rows are read by a second
query that selects **no figures at all** — only `projectId`, `period`, `status` and
`revisionNo` — which is what makes leaking one impossible rather than merely unlikely.

Gaps in reporting stay `null` and break the curve; nothing is interpolated.

### Module 5 — Report attachments
`lib/server/attachments/` · pure rules in `lib/attachments.ts`

Upload, scoped download and removal. See §3.8.

### Module 6 — Password recovery
`app/forgot-password/`, `app/reset-password/` · `lib/server/auth/` · `lib/password-reset.ts`

Four rules hold this feature up, each with a real failure mode behind it:

1. 🔴 **The reset page performs no auth call on page load.** The emailed link lands on a page
   with an explanation and a `Continue` button; the token is spent only on an explicit press.
   Corporate mail scanners fetch every URL in an inbound message, and a recovery token is
   single-use — so a load-time exchange means *the scanner* burns the token and the real user
   is told their brand-new link has expired.
2. 🔴 **`verifyOtp({ token_hash })`, never `exchangeCodeForSession`.** `@supabase/ssr`
   hard-codes PKCE, whose verifier lives in the browser that *requested* the link — so a code
   exchange fails whenever the mail is opened on another device, which is the normal case.
3. 🔴 **Recovery containment.** A successful exchange sets an `httpOnly` cookie, and the proxy
   confines that session to the reset screen. It is containment, not a privilege boundary.
4. 🔴 **Global sign-out** — `signOut({ scope: "global" })`. A local sign-out would end the
   victim's own session and leave an attacker's refresh token working, which is the one
   session the reset existed to kill.

**Enumeration resistance:** one success sentence for every outcome — unknown address,
deactivated account, missing profile row, provider refusal — plus a timing floor on both
paths. The result type has no "not found" variant and must never gain one.

### Module 7 — User provisioning and account lifecycle
`app/(app)/users/`, `app/set-password/` · `lib/server/users/` · `lib/user-provisioning/`

Inviting, activating, deactivating, reactivating and re-roling accounts.

- 🔴 **The last-admin guard takes row locks** inside the same transaction as the write. A
  plain count under READ COMMITTED lets two administrators deactivating each other both pass,
  leaving zero — a permanent lockout repairable only by hand-editing production.
- 🔴 **Creating a user is a dual write across two systems** with no shared transaction. The
  auth user is created first (a profile row pointing at a nonexistent auth user is worse:
  it satisfies every foreign key while being unusable), then the profile row; a failure
  triggers a compensating delete, and a failure of *that* writes a reconciliation audit row
  carrying the orphaned id. The real safety net is the proxy's account-state check.
- **Deactivation is never a delete**, and the profile row is the enforcement: the proxy reads
  status on every request, so the account is locked out the instant the transaction commits.
- **Reactivation restores to the right state** — back to `PENDING_ACTIVATION` if the person
  never set a password, because they have no password to come back to.
- **Invitation resends are throttled** (60 s cooldown, 5 per hour), counted from the audit
  trail rather than from a column, because the trail already records every send and two
  counters drift.

`/set-password` is `/reset-password`'s twin and shares its component and its four rules.
🔴 The containment cookie records **which** flow it is: with two restricted session types, a
cookie that only records "restricted" would let a recovery session complete an activation, or
an invite session set a password and leave the account `PENDING_ACTIVATION` forever — a
working credential on an account the proxy then refuses.

### Module 8 — Account screen
`app/(app)/account/` · `lib/server/account/`

**An accountability surface, not a profile.** No photo, no editable display name. It answers
three questions in order: who am I acting as, what am I entitled to do, what have I done.
Everything is read-only on purpose — the name here is the name printed against every report
the person filed.

🔴 **The sign-in address is read from the auth session, not from the profile column.** The two
disagree in this deployment (see §7), and `getCurrentUser()` joins on the id so it never
notices. Printing the profile column would show an address that cannot sign in.

### Cross-cutting

| Concern | Where |
|---|---|
| Pure domain rules, safe on both sides | `lib/periods.ts`, `lib/money.ts`, `lib/monitoring.ts`, `lib/review-rules.ts`, `lib/attachments.ts`, `lib/report-fields.ts`, `lib/calendar.ts`, `lib/tanauan.ts` |
| Policy, client-safe | `lib/project-lifecycle.ts`, `lib/user-provisioning/policy.ts`, `lib/entitlements.ts` |
| Authorization guards | `lib/authz.ts` |
| Database client | `lib/prisma.ts` — one singleton, no second client |
| Supabase clients | `lib/supabase/{client,server,proxy,admin}.ts` |
| Shared UI | `components/*.tsx` (used by 2+ features), `components/ui/*.tsx` (generated primitives) |
| Design tokens and theme | `app/globals.css`, `lib/theme.ts` |

---

## 5. Repository layout

There is no `src/` directory. `@/*` is aliased to the repository root.

```
app/                  Routes only: page.tsx, layout.tsx, loading.tsx, error.tsx, route.ts
  login/                Public sign-in
  forgot-password/      Public — request a reset link
  reset-password/       Public — redeem it (a recovery session is confined here)
  set-password/         Public — redeem an invitation (an invite session is confined here)
  (app)/                Every authenticated screen; layout.tsx is the app shell
    _components/          Shell pieces
    dashboard/            Module 4
    projects/             Module 1
    reports/              Module 2
    review/               Module 3
    users/                Module 7
    account/              Module 8
  attachments/[id]/     Authorized download redirect (Module 5)
components/           Shared components used by 2+ features
components/ui/        shadcn / Base UI primitives — generated by the CLI, not hand-written
lib/                  Cross-cutting helpers and pure domain rules
lib/server/           Server-only feature code, one folder per feature
lib/supabase/         Supabase client factories
prisma/               schema.prisma + migrations/ (never edit an applied migration)
docs/                 This file, setup notes, one-off scripts
proxy.ts              Root — the Next 16 proxy
```

**Where a new file goes**

| Kind | Location |
|---|---|
| Authenticated route | `app/(app)/<feature>/page.tsx` |
| Component used by one route subtree | `app/(app)/<feature>/_components/<name>.tsx` |
| Component used by 2+ features | `components/<name>.tsx` |
| shadcn primitive | `components/ui/<name>.tsx` — add via the CLI |
| Mutation | `lib/server/<feature>/actions.ts` (`'use server'`) |
| Server-side read | `lib/server/<feature>/queries.ts` |
| Input validation | `lib/server/<feature>/schema.ts` |
| Server helper shared by both | `lib/server/<feature>/lookups.ts` |
| Pure rule needed by client and server | `lib/<concept>.ts` — no database, no secrets |
| Test | `__tests__/` beside what it tests |

Directories and filenames are kebab-case; React components are exported PascalCase.
**Indentation is tabs** — match the file you are editing.

---

## 6. Environment and configuration

### Environment variables

Names only. 🔴 **`.env*` is gitignored and must stay so.** Never put a connection string, key
or token into code, a document, a prompt or a commit message.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Application connection, through the pooler (port 6543). |
| `DIRECT_URL` | Migrations, non-pooled (port 5432). |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser key. RLS denies it everything. |
| `SUPABASE_SECRET_KEY` | Server-only. Storage, and the admin API for provisioning. |
| `NEXT_PUBLIC_SITE_URL` | Absolute origin, no trailing slash — where emailed links land. |

The site URL is read from configuration and never derived from the `Host` header, which is
attacker-controlled and would let someone redirect another person's reset link. The code
throws rather than guessing if it is missing.

### Configuration that lives in the Supabase dashboard

🔴 **Not reproducible from this repository.** A fresh environment must repeat all of it.

1. **The `report-attachments` storage bucket**, private, with no policies.
2. **The Reset Password email template** must use `{{ .TokenHash }}`, pointing at
   `{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&type=recovery`. With the default
   template the link points at Supabase's own verify endpoint, which consumes the token before
   the browser reaches this application — **no amount of care in our code can prevent that.**
3. **The Invite email template**, which is separate, pointing at `/set-password` the same way.
4. **The redirect allowlist** must include `/reset-password` and `/set-password` on every
   origin. Supabase silently falls back to the site URL when a redirect is not allowlisted, so
   this fails without an error.
5. **Public email signup disabled.**
6. **Custom SMTP.**

---

## 7. Known gaps

Stated plainly, because a documentation file that only lists what works is not useful.

### Blocking

🔴 **Custom SMTP is in testing mode, so mail reaches exactly one address.** Supabase sends
through Resend on an unverified domain, and Resend's sandbox rule is that a testing sender
may only mail the account owner's own address. Every recovery and invitation to anyone else
fails at the provider. **This is invisible from the UI by design** — the enumeration
resistance in Module 6 folds a refused send into the ordinary success panel, so the requester
is told to check their inbox and nothing ever arrives.

**The auth logs are the only place this shows. When someone reports that password reset does
not work, read them first — do not debug the account.** The fix is one setting: verify a
domain at Resend and change the `from` address. No code changes.

### Data

🔴 **The two email columns disagree.** `public.users.email` and `auth.users.email` hold
different addresses on all three seeded accounts, though the ids match. **The address people
sign in with is the `auth.users` one.** Anything resolving a person from a typed address must
go through `auth.users` and then to `public.users` by id. Repairing this means deciding which
address is authoritative — TWD's call, not a developer's.

Consequences still open: `/users` lists the profile addresses, which are the ones that
*cannot* sign in; and `User.lastLogin` is never written, so that column reads "Not recorded"
for everyone.

### Not built

- **Export / report generation.** No code, no chosen format. When it lands it must read its
  figures from `lib/server/dashboard/queries.ts` rather than recomputing them.
- **Corrections after approval.** `revisionNo` and `supersedesId` exist but are unused. There
  is no path for reversing a mistaken decision — `ReviewAction` is append-only by design, so
  a correction is a new report, not an edit.
- **Nothing sets `ProjectStatus.COMPLETED`.** The enum value exists and no action writes it,
  so that filter reads zero permanently until a "mark as completed" path is built.
- **A browse screen for approved reports**, beyond the review list and the per-project period table.
- **Changing an existing user's email address** — deliberately out of scope; it needs its own
  confirmation loop on both addresses.
- **No `TWD_VIEWER` account exists**, so that role's screens are untested by hand. One can now
  be created from `/users`.

---

## 8. Testing

Two suites, both `vitest`.

| Command | What it runs |
|---|---|
| `npm test` | Unit tests. Mocked, fast, no database. |
| `npm run test:integration` | Integration tests against the **real** database and Supabase. |

**As of 2026-09-10: 407 unit tests and 118 integration tests, all passing.**

Integration rows are prefixed `__itest__` through `__itest7__` and are cleaned up before and
after every run. The suites are written to fail loudly rather than skip: the attachment suite
fails if the storage bucket or the secret key is missing, rather than quietly passing.

What they are actually for — these are the tests that earn their keep:

- **Concurrency.** Two approvals raced against the live database must yield exactly one review
  action; two administrators deactivating each other must leave one survivor.
- **Cross-organisation isolation.** The Prisma fake *evaluates* the `where` clause, so a
  missing scope fails the test rather than passing on a mock that returns whatever it is told.
- **Secret containment.** `lib/__tests__/secret-containment.test.ts` walks the static import
  graph and fails if any `'use client'` module transitively reaches the admin client, Prisma,
  or the authorization guards.
- **Structural rules that have no runtime signal.** The password-link screen is asserted to
  contain no effect at all, because a load-time token exchange would look completely normal in
  development and fail only behind a corporate mail scanner.
- **Real recovery.** The recovery suite creates a disposable auth user, mints a real token,
  and drives request → exchange → update → global sign-out → stale-token rejection against
  live Supabase. It never touches a seeded account.

---

## 9. Conventions

- **One module at a time.** Finish and verify a module before starting the next.
- **Migrations, not drift.** Schema changes ship as checked-in Prisma migrations. Anything
  applied by hand in the dashboard must be back-filled into one.
- **Audit every state change**, in the same transaction as the change.
- **Approved is immutable.** No code path updates a row whose status is `APPROVED`.
- **No shared accounts.** Every person has their own row tied to a Supabase auth id. When an
  administrator encodes on behalf of SLW, the acting administrator is recorded as the actor —
  never impersonated.
- **No business queries from client components.** A `'use client'` file must never import
  Prisma, the authorization guards, or anything reading a secret.
- **Confirm before destructive or government-facing actions**, disable the control while in
  flight, and surface validation errors on the form rather than throwing.

The design language — typography, colour, motion, responsive strategy, and the measured
contrast figures behind every shipped token pair — is documented in `CLAUDE.md` §10.
