# Recoverable project deletion

Admin can select **Delete** in the Projects table's Actions column or its mobile record actions. A confirmation names the project and explains retention. Cancel does not submit; the dialog stays open on errors and prevents repeat submissions while pending.

Deletion moves the project to **Projects → Project Trash**. It hides the project and its documents from ordinary project lists, archives, dashboard totals, document discovery, preview/download routes, historical reports, attachments and activity pages. Admin can restore it from Trash. Restoration preserves its ongoing, completed or archived status; an archived project still requires the existing archive restoration action before editing. GM cannot delete projects, view Trash or restore deleted projects, including through forged Server Action requests.

Physical files, document versions and document trash markers, milestones, historical reports and their evidence links remain intact. No permanent deletion or automatic purge is provided. The exact normalized project title remains reserved while the project is deleted: restore the record before uploading to that title. Downloads already received and previously issued cloud URLs cannot be recalled; legacy signed URLs retain their existing expiry.

## Data and concurrency

Migration `20261011150000_project_trash` adds nullable `Project.deletedAt` and `deletedById`, a restricted user foreign key, an index and a consistency constraint. Existing rows receive null values. It changes no existing project lifecycle values or file references.

Delete and restore authenticate and authorize Admin server-side. They lock the same project row as all upload, metadata and lifecycle mutations, then change only deletion markers and create an audit event in one transaction. Repeated requests are idempotent. Audit failure rolls the markers back. Protected queries exclude deleted parents, including the branch that permits pinned historical evidence. The shared row lock rejects mutations on deleted projects with restoration guidance. Background extraction may finish on retained bytes; it does not restore or expose a deleted project.

`PROJECT_DELETED` and `PROJECT_RESTORED_FROM_TRASH` events become visible in the project's Activity History after restoration. Successful actions invalidate project, document and dashboard pages.

## Validation

- Automated authorization, visibility, row-lock, recovery, retry, audit and responsive UI tests; full test suite, lint, Prisma validation and production build.
- Isolated PGlite database with all migrations, actual Server Actions, retained PDF bytes and private delivery handler: deletion/restore, GM access denial/recovery, pinned evidence guard, reserved title, blocked upload and failed-audit rollback. Authentication is simulated in this isolated test.
- Isolated jsdom with the real Base UI confirmation: cancel, pending state, failure, retry and successful close.
- Private public-schema backup made before applying the additive migration. Read-only comparison afterward verifies historical IDs remain present. No real project was deleted as a test.
- Live browser interaction and physical two-computer LAN behavior were not exercised in this task.
