> **Current document-management workflow — 2026-10-11.** Progress Updates is retired from active UI, routes and mutations. Admin manages projects; Admin and GM upload and describe documents. The dashboard shows projects, logical documents, recent successful uploads and configured category counts. Historical reports/evidence remain read-only. See [the implementation and verification report](document-management-redesign-2026-10-11.md). Older progress-workflow sections below are retained historical documentation, not current behavior.

> **Local database and sign-in — 2026-10-19 (supersedes every Supabase Auth, Resend/SMTP and hosted-database statement below).** Sign-in, sessions and one-time setup/reset codes are now part of this application and its PostgreSQL database, which runs on the dedicated PC. No e-mail is sent; administrators hand codes over in person. Moving the existing data off Supabase is `npm run db:move-to-local` (read-only by default), described with the full cut-over order in [`deploy/README.md`](../deploy/README.md) section 10. The 8 historical attachments must be copied off Supabase Storage first. The cut-over itself has not been performed.

# Internal TWD repository: implementation and deployment

Approved direction (2026-10-11): a dedicated PC holds project files; only active TWD GM/Admin profiles access the application; Admin publishes progress immediately; GM monitors. GM retains account management and project archive/restore. SLW and viewer identities remain for historical attribution but cannot sign in to protected features, activate invitations, or recover access.

Latest upload approval (2026-10-11): both GM and Admin may upload documents and replacement versions. Document metadata editing, trash and restoration stay Admin-only. Current macOS storage/scanner setup and exact deployment instructions are in [the local upload setup report](local-upload-setup-2026-10-11.md); scheduled updates/backups and two-PC HTTPS acceptance remain deployment tasks.

The approved project workspace redesign is described in [the UI usage and verification guide](/Users/dan/project-monitoring/docs/project-workspace-ui.md). Project details now group Overview, Documents, Progress Updates and Activity History; dashboards and update defaults reflect the signed-in role. These presentation changes do not alter the deployment or historical-storage boundary below.

## What has changed

The existing Next.js 16 / React / Prisma 7 / PostgreSQL / Supabase Auth application remains. Project registration, financial information, locations, date revisions, planned baselines, charts, account invitations, and the design system remain. Baselines still lock once any report exists. New optional description and responsible personnel fields supplement existing project information.

Admin creates projects, records milestones, uploads categorized documents, saves unpublished progress drafts, links exact document versions, and explicitly publishes an immutable `PUBLISHED` update. Both GM and Admin can see drafts; drafts never contribute official figures. GM approval/return actions are retired; old review links redirect to the retained report. Historical `APPROVED` reports and new `PUBLISHED` updates drive charts. The highest official revision for each period supplies its figure. A correction creates a new numbered record with a reason and a source link; old figures/evidence are retained. Historical drafts/submissions/returns stay unchanged and can be the source of a new internal revision. Nothing automatically approves them.

Completion requires the latest official figure to be 100%, all milestones completed, and no unpublished internal drafts. Admin can reopen with a reason. Existing GM/Admin archival preserves all records and restores the status recorded before archival. Archival is a database lifecycle state: files do not move physically and references remain stable. Milestones do not calculate progress; existing percentage reporting remains authoritative.

Document categories are Contracts, Plans, Reports, Photos and Other Documents. Search covers titles, filenames and project names, with project/category filters and pagination. Details show uploader, upload date, size, versions, replacement reasons and availability. PDF/images can open in a browser preview; Office files download. Replacements require a reason, create an immutable version, and check the previous current version. Trash and restoration affect document visibility; files are retained. Evidence pinned to an official update remains retrievable after its document goes to trash. Historical attachments remain visible on their original reports.

Project history includes document, progress, milestone and lifecycle activities. File reads are authenticated and logged; a logging outage is reported to server logs without blocking an otherwise valid download. Request paths and public pages contain no absolute repository paths.

## Deployment boundary

```mermaid
flowchart LR
  Clients[GM and Admin browsers on TWD LAN] --> HTTPS[HTTPS reverse proxy on dedicated PC]
  HTTPS --> App[Next.js Node service on dedicated PC]
  App --> DB[PostgreSQL on the dedicated PC: records, accounts, sessions]
  App --> Disk[Protected local document volume]
  App --> Scanner[Local ClamAV scanner]
  Operator[Scheduled maintenance operator] --> Backup[Separate encrypted backup destination]
  Disk --> Backup
  DB --> Backup
```

The dedicated PC must actually run the backend. A hosted function or Vercel process cannot persist files onto that PC through this filesystem adapter. GM/Admin browsers upload to the dedicated PC over HTTPS; downloads go through its authenticated routes. Browser downloads go to the browser user's chosen download location, separately from permanent repository storage. There is no shared-drive URL or direct static-file server.

**Files become local; database and identity hosting do not move automatically.** The current hosted PostgreSQL/Supabase services still require network access. This release does not promise fully offline operation. A local PostgreSQL/auth migration is a separate project. When the PC is offline, its application and local documents are unavailable. Do not deploy multiple independent servers pointing at unrelated folders. The upload concurrency limit is per process; use one application service on this PC.

Before cutover confirm PC OS, service account, stable LAN name/address, certificate, available capacity, backup device, uptime/UPS, Supabase callback allowlist and Internet availability. Keep PC sleep disabled while serving, auto-start the service after reboot, and restrict inbound access to the authorized LAN or VPN. Keep database/scanner/storage secrets server-only. Maintain the existing invite/recovery containment and SMTP setup described in `user-provisioning-setup.md`.

## Storage configuration and security

Copy `.env.example` to protected deployment environment configuration and supply actual values. Do not commit secrets.

| Variable | Purpose |
| --- | --- |
| `DOCUMENT_STORAGE_ROOT` / `LOCAL_UPLOAD_DIR` | Absolute directory on the dedicated PC, outside the application checkout and web root. `storage:check -- --init` creates it safely. Alias values must agree if both are set. No path is hardcoded in source. |
| `DOCUMENT_SCANNER_EXECUTABLE` | Absolute path to the locally installed **ClamAV clamscan-compatible executable**. Its signature database must be current. Other scanners with different command line contracts need an adapter. |
| `DOCUMENT_SCANNER_DATABASE` | Optional absolute ClamAV signature directory; absent uses the scanner's default. Scans reject signatures older than three days. |
| `DOCUMENT_MIN_FREE_MIB` | Minimum remaining space, default 512 MiB, minimum 64. Set higher based on actual workload. |
| `DOCUMENT_BACKUP_ROOT` | Existing protected destination outside the live repository tree, on separate backup media. |
| `PG_DUMP_EXECUTABLE` | Optional pg_dump executable; otherwise found on PATH. Use a version compatible with the database. |
| `DATABASE_URL` / `DIRECT_URL` | Existing application and direct PostgreSQL connections. Operator dumps use DIRECT_URL. |
| `NEXT_PUBLIC_SITE_URL` | HTTPS origin (no trailing slash) browsers and invitation/password links use for the dedicated PC. Corrected 2026-10-19: earlier revisions of this guide named `NEXT_PUBLIC_APP_URL`, which no code reads. |

The service account alone should write the live repository. Restrict directory ACLs; on POSIX created directories use 0700 and files 0600, and on Windows explicitly apply equivalent NTFS ACLs. No browser OS account needs filesystem access. Keep storage on a filesystem supporting atomic hard links, on one volume for staging/final files. Do not use an unverified network/sync drive. Enable OS disk encryption and malware protection. The application validates path segments, rejects traversal and symlink parents, and opens files without following final symlinks where the OS supports it. Host ACLs are necessary to prevent another local process replacing directory parents during a file operation.

```text
<configured DOCUMENT_STORAGE_ROOT>/
  Projects/<project UUID>/
    PDF|WORD|EXCEL|IMAGES/
      <document UUID>/<version UUID>.<validated extension>
  Staging/<version UUID>.part
```

The type folder comes from the inspected content (`fileTypeFolder` in `lib/documents.ts`), not from the document category; corrected 2026-10-19, when this guide still described category folders. Project names and original filenames do not form paths. Relative storage keys are server-only. Categories are metadata only, so changing one never moves an immutable version file. Project IDs remain existing UUIDs rather than adding a second human numbering system. Archives remain in these stable project folders. Backups belong on separate storage, not a `Backups` subfolder on the same disk.

New files must be nonempty and at most 20 MiB. Server inspection checks content signatures/container type, declared type and filename extension, then sanitizes display filenames and calculates SHA-256. The allowlist is PDF, JPEG/PNG/WebP, DOCX and XLSX. New legacy DOC/XLS files must first be converted; historical originals stay accessible. Content inspection does not prove a file harmless: mandatory malware scanning runs before publication. Scanner failure, interruption or an unexpected finalization failure leaves a pending/quarantined version, never a silent cloud fallback. DOCX/XLSX do not execute or render server-side. Preview uses a restricted content policy and nosniff; responses are private/no-store. Delivery verifies size and checksum on the open handle and supports byte ranges for PDF readers. Responses use a bounded buffer (maximum 20 MiB), not unbounded streaming.

## Write/recovery protocol

```mermaid
flowchart TD
  A[Authenticated Admin upload] --> B[Validate size, content, category and operation ID]
  B --> C[Lock project and record PENDING version]
  C --> D[Write unique staging file and flush]
  D --> E{Local malware scan succeeds?}
  E -- No --> Q[Quarantine and retain for operator review]
  E -- Yes --> F[Atomically create immutable destination without overwriting]
  F --> G[Lock project and recheck archive or deletion state]
  G --> H[Mark READY, advance current version, record audit]
  G -- Changed --> Q
```

Database and filesystem do not share a transaction. Pending rows precede filesystem writes, operation IDs make retries identifiable, finalization refuses overwrites, and a reconciler handles files left between steps. A disk full or scanner timeout does not replace an existing version. Scan-failed versions block further replacements on that document until reviewed. There is no automatic deletion of quarantined or unreferenced files, no resumable multipart upload, and no UI hard-delete; failed uploads require retry/reconciliation. Only an operator can recover a specific scanned, hash-verified version. An unrecoverable PENDING/QUARANTINED upload can be explicitly marked FAILED with an audit reason, allowing a new replacement while retaining its bytes and metadata. Replacing a version never modifies evidence pinned to the previous version.

## Additive migration and historical files

Migration: `prisma/migrations/20261011090000_internal_repository/migration.sql`.

It preserves all existing enum values, users, projects, reports, attachments and reviews. Existing reports get `origin=LEGACY_SLW` (the old workflow provenance, including historical Admin entries). It adds `PUBLISHED`, publication timestamps, optional project metadata, `documents`, `document_versions`, `report_documents`, and `project_milestones`. Foreign keys restrict deletion of referenced users/projects/attachments; size/checksum constraints reject invalid ready local records. Database triggers protect historical/published reports, immutable version identity, and official evidence; evidence must belong to the same project. New tables use the existing deny-all browser data API RLS policy. Server database credentials remain privileged, so application authorization is still mandatory.

Do not remove old role enum values or reassign historical authors to Admin. Access is denied centrally by current role, active status and TWD organization. Any actual retirement or account conversion is a reviewed account-management operation; no bulk user deletion is part of this migration.

Cutover order:

1. Export a pre-migration database backup and preserve the Supabase attachment bucket and Auth identities; verify counts and restore access on an isolated environment. Confirm at least one active TWD Admin and GM can sign in.
2. Rehearse migration and all acceptance flows on an isolated database/storage root with test Auth accounts. Existing integration tests from the SLW era are historical and must be updated before running them against the new workflow. Never point mutation tests at production.
3. Stop all app instances/writers and keep the old release from accepting writes. Run `npx prisma migrate deploy` with verified target credentials. Migration changes neither Auth provider configuration nor cloud objects. Apply the new code and generated Prisma client together; new-table reads require the migration first.
4. Run operator inventory and dry-run import. Apply historical metadata import if counts/references agree. Import creates one repository document/version per attachment, preserves uploader/date/name/type/size, and links the original report; bytes still come from the existing private bucket.
5. Dry-run file copy; with writes stopped, copy, malware-scan, size-check and checksum-verify each object, then switch only that version's reference to LOCAL. Failed copies retain the cloud reference. Repeat idempotently after investigation. Cloud source objects and original Attachment rows are never deleted by these tools.
6. Reconcile and confirm every expected version is READY and available. Compare report/attachment/user counts and document mapping counts with the inventory. Take and verify a full post-copy backup, then perform recovery rehearsal before retiring cloud file reads.
7. Start the dedicated PC application, test GM/Admin flows and retired-role denials, test old attachment URLs, document preview/download, corrections, archive/restore, recovery/invites and missing-file behavior. Activate the operational backup schedule and alerts.

Commands are operator-only and default to inspection. `--apply` is explicit; `--writes-stopped` is an operator attestation, **not** a switch that stops services. There is no maintenance interlock. Stop and drain the app, background jobs and every other writer yourself. Do not run concurrent copy/reconcile/backup processes.

```bash
npm run repository -- --help
npm run repository -- inventory
npm run repository -- import
npm run repository -- copy
npm run repository -- reconcile
npm run repository -- backup
# Only on the verified deployment, with app writes stopped:
npm run repository -- import --apply --writes-stopped --actor <ACTIVE_ADMIN_ID>
npm run repository -- copy --apply --writes-stopped --actor <ACTIVE_ADMIN_ID>
npm run repository -- reconcile --apply --writes-stopped --actor <ACTIVE_ADMIN_ID>
npm run repository -- reconcile --apply --writes-stopped --actor <ACTIVE_ADMIN_ID> --recover <VERSION_ID>
npm run repository -- reconcile --apply --writes-stopped --actor <ACTIVE_ADMIN_ID> --fail <VERSION_ID> --reason "Unrecoverable interrupted upload"
npm run repository -- backup --apply --writes-stopped --actor <ACTIVE_ADMIN_ID>
```

These commands require the existing server-only Supabase admin key for cloud copy and a privileged database connection for repository metadata. Do not expose them in application routes. Scanner logs should be reviewed locally; output identifies failed version IDs without dumping credentials or unrestricted paths into user interfaces. A recovered archive/deleted document must first be restored through normal lifecycle actions.

## Backups, restore and operations

The backup command requires stopped writes. It exports the public database schema/data through `pg_dump`, copies every local version (including trash and history), checks each hash, and writes `manifest.json` only when complete, with a database dump checksum and cloud-dependency counts. A directory without that manifest is incomplete. Missing READY/MISSING files fail the backup rather than silently declaring success. Pending/quarantined versions use staged copies when available and record missing content explicitly. Unreferenced/quarantine leftovers outside tracked versions need a separate protected forensic copy before host replacement.

A public-schema dump **does not include Supabase Auth identities**, auth settings, SMTP configuration, secrets or cloud objects. The manifest says whether document recovery still requires mapped cloud versions or unimported attachments. Until all historical files have been verified locally, maintain an independent bucket export/provider backup. Keep a separately secured record of provider settings and user Auth identity recovery procedures. Do not remove the private bucket merely because one copy run finished.

Configure a nightly operating-system scheduler job that stops/drains the service, runs backup, records success/failure, and restarts the service in a guaranteed cleanup step. It requires an operator-managed environment, active Admin audit identity and credentials. This release supplies the backup operation, not a preinstalled Windows/Linux/macOS scheduler job. Suggested retention for approval by TWD: 14 daily, 8 weekly and 12 monthly copies, with a separate encrypted offline/off-site copy. No retention purge runs automatically. Encryption, separate media, restore ownership and monitoring must be configured on the actual PC; a second folder on the same disk cannot survive disk failure. Test restore quarterly and after deployment/storage changes. Choose recovery point/time targets with TWD before production acceptance.

Recovery procedure: stop application writes; verify manifest and database dump checksums; provision a replacement PC and restricted directories; restore the matching database dump to an isolated database first; copy **the manifest's matched file set** to the new root with original relative keys; restore required Auth identities/provider configuration/cloud dependencies; run reconciliation against that environment; verify old URLs and user/project/report counts; smoke-test before redirecting the LAN service. For a single missing file, restore exactly its verified backup bytes at the existing immutable key and reconcile that version. Never change a checksum to match unexplained corruption. No automatic in-place database restore command is supplied.

Rollback: keep the pre-migration backup, previous build and source bucket. With writes stopped, coordinate code/schema rollback from the verified snapshot. Simply starting the old SLW release against a migrated database is unsafe: it will not understand PUBLISHED and database guards reject legacy edits. Once new data exists, prefer a forward repair; restoring an older snapshot loses changes and needs a reviewed recovery plan. Imported cloud source objects remain available for a reverse storage-reference migration if separately planned.

Monitor free space, filesystem availability, scanner signature age/exit status, failed uploads, READY/MISSING counts, database connectivity, failed audit writes, backup job exit codes/manifest age and UPS/service health. Run read-only reconciliation on a regular schedule and review discrepancies; applying state repairs remains an explicit operator operation. Storage replacement and backup restoration are documented deployment tasks, not browser settings.

## Verification recorded for this implementation

Admin and GM interfaces now keep official progress and overdue updates in the monitoring summaries. Historical submission/return alerts are removed from those summaries; original statuses and decisions remain available through progress records, with review decisions collapsed on historical reports. Supporting documents use one evidence section, retaining historical attachment downloads and avoiding duplicate links for imported READY versions. Account management defaults to TWD GM/Admin accounts and provides a separate historical-accounts view; searches and status filters retain the selected view. The shared footer is compact, SLW artwork is removed from report presentation, and unused approval interface components are removed. These changes do not delete data or alter account-management permissions.

The implementation passes 416 hermetic unit tests, TypeScript, ESLint, Prisma schema validation, a production Next.js 16.4.0 build, and isolated PostgreSQL-compatible migration execution with synthetic data. The isolated migration checks historical/published immutability, same-project evidence, version retention/checksum enforcement, and recovery/soft-delete transitions. Final production acceptance requires the rehearsal/cutover tests above on the selected PC and actual database/provider versions.

On October 11, 2026, migration `20261011090000_internal_repository` was applied to the database configured in `.env.local` to resolve the dashboard's missing `PUBLISHED` enum error. A private PostgreSQL custom-format backup of the public schema was taken first, outside the checkout. After migration, row counts and checksums of original field values matched across all eight existing application tables; the previously failing dashboard Prisma query and reads of all four new tables passed against the application connection. No historical file transfer, Auth configuration change or scheduler installation has been performed. Local storage and scanner configuration remain pending on the dedicated PC.

## Dependency security changes

Next.js and its matching ESLint configuration were advanced from 16.2.12 to 16.4.0 within the existing major release line after the npm audit identified critical advisories, including [Windows-hosted remote code execution](https://github.com/vercel/next.js/security/advisories/GHSA-p293-qw3h-jr36) and [AVIF image optimization remote code execution](https://github.com/vercel/next.js/security/advisories/GHSA-2xp9-vwfh-vxw4). Build-time Prisma and shadcn CLIs are classified as development dependencies; the Prisma client and PostgreSQL adapter remain runtime dependencies. Install development dependencies for generation/build/migration tooling, then use a built production artifact/runtime without exposing development CLIs or dev-server ports. Never apply `npm audit fix --force` blindly: the reported Prisma remediation proposed a major downgrade. Recheck audit findings when producing the actual deployment artifact.

Latest audit after the security updates: `npm audit --omit=dev` reports **zero critical and four high-severity package findings** (`prisma`, `@prisma/config`, `deepmerge-ts`, `mysql2`). Prisma CLI's optional peer dependency graph keeps these in the audit even though the CLI is declared a development dependency. The application uses the PostgreSQL adapter, not a MySQL driver; this does not establish that every tooling context is safe. The full development dependency graph also has outstanding advisories. Review and update tooling in a separate compatibility-tested dependency maintenance change; keep Studio, MCP/tooling services and development servers inaccessible on the LAN. Do not describe this as a clean dependency audit or deploy development tooling as an exposed service.
