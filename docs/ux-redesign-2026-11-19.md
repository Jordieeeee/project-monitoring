# UX redesign — 19 November 2026

A heuristic review of every authenticated screen and the sign-in screen, followed by the
changes made. Severity uses Nielsen's scale: **4** catastrophic · **3** major · **2** minor ·
**1** cosmetic. Each finding names the heuristic it breaks.

**Method.** Every screen was walked as an Administrator against a disposable local database
seeded with six projects, milestones, seven documents (with versions, pending and missing
descriptions), a pending invitation and a deactivated account. Changes were then verified in
the browser at 1440px and 375px, in light and dark themes, including hit-testing of
clickable rows and keyboard focus. No user testing with TWD staff has been done; the
findings are expert review, not observed behaviour.

**Verification.** `tsc` clean, ESLint clean, 489 unit tests pass (11 new). `next build` was
not run, because the working copy's own dev server shares `.next/`. Integration tests were
not run.

---

## Who uses this, and for what

Two people, both at TWD: the **Administrator** (manages projects, uploads and maintains
documents, issues accounts) and the **General Manager** (monitors, uploads, archives,
issues accounts). Typical jobs:

- *When a contractor sends a file, I want to put it on the right project quickly, so it is on
  record and findable.*
- *Before a board meeting, I want to see what has slipped, so I can ask about it.*
- *When someone asks for a document, I want to find and download it in seconds.*

The previous design served the third job reasonably and the first two poorly.

---

## System-wide findings

| # | Problem | Why it hurts | Heuristic | Sev | Change |
|---|---|---|---|---|---|
| S1 | Secondary text, captions **and** links were all the same blue (`--muted-foreground` = `--primary`). | Nothing on a screen read as clickable, and nothing read as secondary — hierarchy collapsed. | Aesthetic & minimalist; consistency | 3 | Secondary text is now a neutral slate `#4A5D73` (6.76:1 on white, 5.92:1 on the page). Links keep the blue. |
| S2 | Sidebar section labels ("Workspace", "Administration") had the same left rule and tint as the **active** link. | Every screen showed three things that looked selected. | Visibility of system status | 3 | Labels are quiet eyebrows. Only the current page is filled. |
| S3 | "Project Archive" was its own nav item but was the Projects screen with a tab pre-selected; on it, "Projects" went dark. | Two paths to one place; the reader's location became ambiguous. | Consistency; recognition | 2 | Removed. The Archived tab on Projects is the one way in, and Projects stays lit on it. |
| S4 | "Account settings" vs "Account management". | Labels differ by one word; you had to open one to learn which it was. | Match with real world | 2 | "My account" and "User accounts" (the latter only shown to roles that can open it). The account menu holds only "My account". |
| S5 | Only a single "← Projects" button for wayfinding; a document three levels down showed only its parent. | No answer to "where am I?"; ancestors several clicks away. | Visibility; user control | 3 | Breadcrumb trail on every nested page (collapses to "‹ Parent" on phones). |
| S6 | Three date formats: `03 May 2026`, `Jun 22, 2026, 10:11 PM`, `2026-05-23`. | The same fact looks different screen to screen; ISO dates read as data, not dates. | Consistency | 2 | One day-first format everywhere: `22 Jun 2026`, `22 Jun 2026, 10:11 PM` (Manila time). |
| S7 | The `ghost` button variant was byte-identical to `outline`. | No low-emphasis control existed, so every secondary row action weighed the same as the one that mattered. | Aesthetic & minimalist | 2 | `ghost` is now borderless until hover. |
| S8 | Raw audit codes on screen (`DOCUMENT_DESCRIPTION_UNAVAILABLE`, `APPROVED`, `RETURN`). | Engineer language in a user interface. | Match with real world | 2 | Missing labels added, plus a fallback that turns any future code into words. |
| S9 | Header repeated "Projects & documents" beside the sidebar that already said it. | Noise in the most-seen strip of the screen. | Minimalist | 1 | Removed; the header carries who is signed in and the account menu. |
| S10 | Page headers squeezed the description into a one-word column beside the buttons at phone width. | Unreadable intro text on the screens people open first. | Flexibility (responsive) | 2 | Title block keeps a 28rem basis; actions wrap below it when both don't fit. |
| S11 | Tabs were bordered buttons; the selected one was a filled navy block. | Competed with the page's primary action; unselected tabs looked like actions, not places. | Consistency | 2 | Underline tabs with counts ("Documents 3"), used on projects and on User accounts. |
| S12 | The warning orange (`#E67E22`) was used for icons and is 2.85:1 on white. | Fails WCAG 1.4.11 for graphical objects. | Accessibility | 2 | New theme-aware `--attention` token: `#9A5000` (5.96:1) light, `#F2B66D` (8.29:1) dark. |

---

## Screen by screen

### Sign in (`/login`)

| Problem | Sev | Change |
|---|---|---|
| Institutional copy described the **retired** workflow ("administrators publish progress updates"). | 2 | Describes what the system holds now: projects, milestones, documents, all attributed. |
| "Secure Sign in" heading, "Log in with your issued administrator account" — mixed "sign in"/"log in", and GMs are not administrators. | 1 | "Sign in"; "Use the email address and password for the account Tanauan Water District issued to you." |

### Dashboard (`/dashboard`)

| Problem | Sev | Change |
|---|---|---|
| Led with two totals ("6 projects including archives", "7 documents") and a file-type breakdown. None prompts an action. | 3 | Rebuilt around three questions, in order: **what needs attention**, what happened recently, what is coming up. |
| Nothing said that a milestone had slipped, a project had passed its target date, a photo had no description, or an invitation was never completed — the four things someone can actually fix. | 4 | **Needs attention** panel: overdue milestones, ongoing projects past their target, documents with no description, pending invitations (only for roles that can open User accounts). Every row opens the place to fix it. Exact counts; lists bounded at 5 with "n more". |
| Recent uploads: each row had View + Download buttons and a type badge floating far right. | 2 | Whole row opens the document; one Download icon button; type chip leads the row; "New" vs "Version n". |
| — | — | **Due in the next 30 days** panel for upcoming milestones. |
| — | — | Key figures: Active projects (of total), Documents, Uploaded this week, Overdue milestones (turns red when non-zero). |

All figures still come from **one SQL statement** (one snapshot). "Today" is Manila's date.

### Projects (`/projects`)

| Problem | Sev | Change |
|---|---|---|
| Three buttons on every row (Documents, Archive, Delete) — 18 buttons for six projects, with the destructive one beside the reversible one. | 3 | One action per row (Archive or Restore). "Move to trash" moved to the project's own page. "Documents" removed — the row opens the project. |
| Columns "Date created" and "Created by" carried no information (one administrator registered everything). Target date, the thing worth scanning, was absent. | 2 | Project (+ location), **Target completion** with a "Past target" flag, Documents, Status. |
| Only the title was clickable. | 2 | Whole row is one stretched link (middle-click/new tab still work; actions lifted above it — hit-tested). |
| Search and status tabs on two separate rows; "Project Trash" competed with the primary action. | 1 | One toolbar; "Trash" is a ghost button. |
| Delete button said "Delete" but the dialog said "move to Project Trash". | 2 | Trigger, title and confirm all say "Move to trash". |

### Project workspace (`/projects/[id]`)

| Problem | Sev | Change |
|---|---|---|
| "Ongoing · Target 19 Mar 2027 · Maria Santos" — whose name? | 2 | Labelled facts: Status · **Target** · **Responsible**, with "Past target" when it applies. |
| No primary action in the header; uploading required going to the Documents tab first. | 2 | **Upload documents** is the primary action; Edit, Archive, Move to trash follow in order of reversibility. |
| Milestone dates in ISO (`2026-05-23`); no progress summary; overdue milestones looked identical to on-time ones. | 3 | "2 of 4 complete" with a bar; per-milestone icon + pill (Completed / *n* days overdue / Due in *n* days); readable dates. Dashboard links land on `#milestones`. |
| Four full-width tinted "Edit milestone" bars outweighed the milestones; edit fields had no visible labels. | 2 | Quiet "✎ Edit" disclosures; every field has a visible label. |
| "Mark completed" form was always shown, then refused when milestones were open. | 3 | Says up front how many milestones are open and shows the form only when completion is possible. |

### Documents (`/documents`, project Documents tab)

| Problem | Sev | Change |
|---|---|---|
| Three buttons per row; "Details & versions" duplicated the title link. | 2 | Row opens details; Preview and Download as labelled icon buttons. |
| "Available" printed on every row. | 1 | Only abnormal states show (In trash, Processing, Upload failed…). |
| "Trash" was a checkbox beside Search — a place disguised as a filter. | 2 | Current / Trash tabs. "Clear" appears only when something is filtered. |
| Earlier report attachments open by default under every project's documents. | 1 | Collapsed "Files from earlier progress reports (n)". |
| Pagination said "7 documents · Page 1" with no range. | 1 | "Showing 1–40 of 120" when there is more than one page. |

### Upload documents

| Problem | Sev | Change |
|---|---|---|
| **Project was a free-text field; any typo silently created a second project.** | 4 | Type-ahead list of existing projects, and a live line under the field: ✓ *Adds to the existing project* / ⚠ *archived — restore first* / ＋ *a new project will be created*, with **"Did you mean …"** buttons. Matching mirrors the database's `twd_project_title()`; the server still decides. |
| Inside a project, the project was a read-only text box (looks editable). | 2 | "Adding to **Project name**" as text. |
| Operator instructions ("chmod 700 … npm run storage:check") shown as "Backend setup needed". | 2 | "Uploads may not be accepted yet" in an amber notice, framed as something to pass on. |
| Long technical helper copy ("Server inspection and malware scanning run before publication", "MiB"). | 1 | Plain, shorter copy. |

### Document details (`/documents/[id]`)

| Problem | Sev | Change |
|---|---|---|
| Every version was a full card with its own Preview/Download and editor — the current description and an obsolete one at the same weight. | 3 | Current version first (description, file, uploader, why it replaced the last); earlier versions as a compact list with icon actions and a collapsed description. |
| Download — the reason most people arrive — was inside a version card. | 2 | **Download** is the header's primary action, with Preview beside it. |
| "Replace document" form repeated the project as a read-only box. | 1 | "Upload a new version", with what happens to the current one stated. |

### User accounts (`/users`)

| Problem | Sev | Change |
|---|---|---|
| "Organisation" column said "Tanauan Water District" on every TWD row. | 1 | Shown only on Historical accounts. |
| View tabs were underlined text, unlike every other tab. | 1 | Same underline tabs as the project workspace. |
| Copy referred to "reports, review decisions" (retired). | 1 | "documents, project changes and audit entries". |

### My account (`/account`)

| Problem | Sev | Change |
|---|---|---|
| Activity list showed `DOCUMENT_DESCRIPTION_UNAVAILABLE`. | 2 | Human labels (S8). |
| Title "Account settings" though nothing is settable except the password. | 1 | "My account". |

---

## Follow-ups, done the same day

1. **Native `confirm()` removed.** Moving a document to trash (and restoring it) now uses
   `components/confirm-action-dialog.tsx`, the product's own dialog, with "Keep document"
   as the safe choice. `ActionForm` lost its `confirmMessage` option so it cannot come back.
   Found and fixed while verifying: a dialog closed by gating `open` on `!state.ok` can never
   reopen if React reuses the instance (trash, then restore, on the same page); it now
   closes with an effect.
2. **User-account row actions have a hierarchy instead of a menu.** The component documents
   a deliberate decision against a dropdown (no menu primitive, at most three actions,
   card layout would get worse), and that reasoning holds. The real problem was equal
   weight: issuing a code stays outlined; Change role and Deactivate are quiet ghost
   buttons, Deactivate in red text rather than a filled red block.
3. **Categories are usable.** Shown on every document row and the document page,
   filterable on Documents (beside file type), and editable by Administrators under
   *Manage document* (`manageDocument` `edit` now accepts `category`, audited, unknown
   values refused — tested). Uploads still default to *Other documents*; choosing a
   category at upload time would change the upload action and was not done.
4. **Milestone panel queries moved** to `getProjectMaintenance` in
   `lib/server/projects/workspace.ts`; the component no longer imports Prisma (§7.2).

## Still open

- Choosing a category while uploading (see 3).
- The `ring-ring/50` focus-ring contrast defect recorded in CLAUDE.md §10 is unchanged.
- `components/unsaved-changes-guard.tsx` still uses `window.confirm()` for "leave with
  unsaved changes". That one intercepts navigation synchronously, which a dialog cannot
  do, so it is correct as it is.
