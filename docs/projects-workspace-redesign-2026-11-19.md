# Projects-first redesign — 19 November 2026

The system is reorganised around **Projects**. Every file belongs to a project, so the
separate Documents module is gone; a project is created with a title, an optional
description and its files, and everything about it is one click from the Projects grid.
User management, the profile menu and the dashboard were simplified at the same time.

Four decisions were TWD's, asked before building (all four took the recommended option):

| Question | Decision |
|---|---|
| What does "Delete user" do, given every upload and audit row points at the person? | **Delete if unused, else remove access.** No records → erased. Any record (including a sign-in) → access removed, row kept, hidden from the list. The dialog says which before you confirm. |
| The New user form has a Password field. | **Temporary password, changed at first sign-in.** The admin never keeps a working password for someone else. |
| ZIP and PPTX? | **Both, scanned.** ClamAV scans every ZIP member; encrypted or over-limit archives are refused. ZIP and PPTX are download-only with no automatic description. |
| Location, contractor, budget, dates, milestones and activity are not in the new spec. | **Kept behind "Open full page".** The drawer shows the summary and files; nothing was lost. |

---

## Information architecture

```
Sidebar
├── + New project                     (primary creation action, first, as in Drive)
├── Dashboard                         executive summary
├── Projects                          the workspace
│   └── 6 most recently worked-on projects  → open that project's drawer
└── User accounts                     (Admin, GM)

Header: who is signed in · profile menu (Appearance, Sign out)

/projects                       cards · search · Show (Current/Ongoing/Completed/Archived/All) · Sort · pages of 12
/projects?project=<id>          …with the details drawer open (linkable; Back closes it)
/projects/new                   title · description · files
/projects/<id>                  full page: facts, milestones, activity, edit, archive, trash
/projects/<id>/files/<fileId>   one file: description, versions, replace, rename, delete
/projects?trash=1               Admin's project trash
/users                          one list · + New user · Edit · Delete
/change-password                held here until a temporary password is replaced
```

**Removed:** `/documents` (redirects to `/projects`), `/documents/<id>` (redirects to the file
under its project), `/account`, the Historical accounts tab, invitations and setup-code
screens, the Documents sidebar item, "My account" in the sidebar and profile menu, the
project page's Documents tab (an old `?tab=documents` link lands on Overview).

The file **delivery** route `/documents/<id>/versions/<versionId>` is unchanged: it is an
endpoint, not a screen, and audit entries and historical records link to it.

## User journeys

**Create a project with files.** Sidebar *New project* → type a title (an existing title is
flagged while typing, with *Open it*) → optional description → drag files in (image
thumbnails, icon per type, size, remove) → *Create project and upload 3 files*. The
project is saved first; you land on Projects with its drawer open and the project already
in the grid and the sidebar; the files continue in the **upload tray** (bottom right) with
real per-file progress, then "Checking for malware…", then ✓. A failed file shows why and
offers *Retry*; the rest carry on. Leaving the tab mid-upload asks first.

**Find and use a file.** Projects → search/filter/sort → click a card → drawer: summary
(created, last modified, total files, created by) and the file list. Per file: *View*
(PDF/images open in a tab), *Download*, and a ⋯ menu with *Replace…*, *Rename…*,
*Details & versions*, *Delete…*. Deleting shows a toast with **Undo**; Administrators also
see *Recently deleted* at the bottom of the list with *Restore*.

**Add a person.** User accounts → *+ New user* → full name (username is suggested from it),
username, email, role, temporary password (*Generate* makes a readable one; the
requirement checklist updates as you type) → *Create user*. A toast confirms. Hand over the
password in person; at first sign-in they are held on *Choose your own password*.

## Why each change

| Change | Reasoning (heuristic) |
|---|---|
| Documents merged into Projects | Two routes to the same files split the mental model of where a file lives (consistency; recognition over recall). |
| Project details in a right-hand drawer, not a modal or a page | Keeps the grid visible and the reader's place in it; has the height a file list needs; the Drive/Dropbox/OneDrive pattern (match with the real world). Addressed by URL so it can be linked and Back closes it (user control and freedom). |
| Drawer opens instantly with a skeleton | Data arrives via a Server Function rather than a page navigation, so a click always gets an immediate response (visibility of system status). |
| Uploads in a persistent tray | Creating a project no longer waits on its files; progress stays visible across navigation; each failure is local and retryable (error recovery). |
| XHR upload route (`app/uploads/route.ts`) | `fetch`/Server Actions report no upload progress. The route adds only authentication and a same-origin check; all validation, scanning and audit remain in `uploadDocument`. |
| Cards with equal heights, two-line clamped description | A row of cards reads as a set only if it is even; clamping keeps one long description from breaking the grid (aesthetic, minimalist). |
| Search + Show + Sort in one toolbar, all in the URL | Filtered views can be bookmarked and shared; Back restores them. |
| Recent projects in the sidebar | A just-created project is one click away without a reload — the "appears in the sidebar" requirement. |
| Executive dashboard (4 figures, 3 lists) | The reader scans "how much" then "what is new". One SQL snapshot, so the cards never disagree with the lists. |
| Profile menu: Appearance and Sign out only | Who is signed in is already beside the trigger; one menu, two jobs. |
| Delete user picks erase vs. remove-access automatically, and says which | An audit trail that loses its actor's name is worse than no deletion; the dialog states the outcome before the click (error prevention). |
| Temporary passwords forced to change | Nobody keeps working under a password someone else knows; enforced in the proxy and `getCurrentUser()`, not just hidden in UI. |
| Toasts for success, form-level errors stay on the form | Success should not move the page; a failure must be read where the decision was taken. |

## Component hierarchy

```
app/(app)/layout.tsx
└── <Toaster>                          components/toaster.tsx (Base UI Toast; bottom-left)
    └── <UploadTrayProvider>           components/upload-tray.tsx (context + tray UI; bottom-right)
        ├── Sidebar: New project, MainNav, <RecentProjects>, admin links
        ├── Header: name/role, <AccountMenu> (Appearance, Sign out)
        └── page
            ├── /projects → <ProjectToolbar> (<LiveSearch>, Show, Sort) · <ProjectCard>× · <ProjectDrawer>
            │                 └── <FileDropZone> · FileRow (⋯ <Menu>) · RenameDialog · DeleteDialog · DeletedFiles
            ├── /projects/new → <NewProjectForm> (<FileDropZone>, <FileIcon>, previews)
            ├── /projects/[id]/files/[fileId] → description, versions, <ReplaceFile>
            ├── /users → <LiveSearch> · <UserTable> (<UserFormDialog>, <DeleteUserDialog>)
            └── /dashboard → StatCard× · Panel×3
```

Shared and reusable: `FileIcon` (one glyph and tint per type family, shape carries meaning
without colour), `FileDropZone`, `LiveSearch` (debounced soft navigation, still a GET form
without JavaScript), `useNotify()`, `useUploads()`.

## Server changes

- **Migration `20261119120000_usernames_and_temporary_passwords`:** `users.username`
  (backfilled from each address, unique case-insensitively, CHECK on the shape, 2–32
  characters) and `users."mustChangePassword"`. Applied to the local database only.
- **Sign-in** accepts a username or an address in one field (an `@` decides which).
- **`replaceTemporaryPassword`**, `/change-password`, and containment in
  `lib/server/auth/proxy.ts` + `getCurrentUser()`.
- **`createUser` / `updateUser` / `deleteUser`** in `lib/server/users/actions.ts`, with
  `recordCountsFor` counting every incoming foreign key. Last-admin guard, no self role
  change, no self temporary password, no self delete. Audit: `USER_CREATED`,
  `USER_UPDATED`, `USER_ROLE_CHANGED`, `USER_DELETED`, `USER_REMOVED`.
- **`createProject`** (Admin and GM; same advisory lock and `twd_project_title()` rule as
  uploads), **`loadProjectPanel`**, `listProjectCards` (one statement, "last updated" =
  newest of the project row and any file change), `listRecentProjects`, `getProjectPanel`.
- **`getExecutiveDashboard`** replaces `getDocumentDashboard`.
- Allowlist: **PPTX and ZIP**; types the extractor cannot read start as *Unavailable*
  instead of queueing a job that must fail. A replacement note is now optional.
- 🔴 **Found and fixed:** `next.config.ts` lacked `experimental.proxyClientMaxBodySize`.
  The proxy buffers request bodies only up to **10 MB** by default, so any upload between
  10 and 20 MB was truncated before the upload code saw it. It is now derived from
  `MAX_ATTACHMENT_BYTES`, like the Server Action limit.

## Responsive and accessibility

- Cards: 1 column on phones, 2 from `sm`, 3 from `xl`. Dashboard figures 1 → 2 → 4 columns;
  panels 1 → 2 → 3. The drawer is full-width on phones and 36rem from `sm`; the tray sits
  above the bottom edge on phones so it does not cover the toasts.
- The whole card, recent-project item and dashboard row are each one link (one tab stop;
  middle-click works). The drawer, dialogs and menu are Base UI primitives with focus
  trapping and Escape. Progress bars carry `role="progressbar"` and a value; the tray
  heading is a polite live region; the search announces "Searching".
- Every new colour is an existing token (no hard-coded colours). File-type tints reuse the
  status fills; the glyph shape and the written type carry the meaning without colour.
- Reduced motion: spinners and pulses use `motion-reduce:animate-none`; the global
  reduced-motion block covers the rest.

## Verification

- `tsc` clean, ESLint clean, **503 unit tests pass** (11 new for the user actions, the
  dashboard and Projects-page tests rewritten, username rules added).
- In the browser: the sign-in screen, forgot-password copy, and `/change-password` refusing
  an anonymous visitor.
- ✅ **Since verified** in the browser, over HTTP for every role, by the integration suite
  and by `next build`: see [the QA audit](qa-audit-2026-11-19.md), which also lists the
  15 defects it found and fixed.
- 🟡 The running dev server was started before `prisma generate`; restart it so the client
  knows the two new columns.

## Still open

- The older invite / setup-code / deactivate / reactivate / change-role actions remain in
  `lib/server/users/actions.ts` with their tests. Nothing on screen uses them; the console
  break-glass path (`npm run accounts`) still issues codes. Remove them once that path no
  longer needs them.
- `changePassword` (self-service with the current password) has no screen since `/account`
  was retired. Administrators reset passwords via Edit user.
- Files from earlier progress reports are reachable from **Activity → Historical progress
  records** on the full project page, not from the drawer.
- Choosing a category at upload time; categories are still editable on the file page.
