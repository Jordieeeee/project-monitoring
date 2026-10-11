# TWD document management implementation report — 11 October 2026

## A. System analysis

The application uses Next.js 16.4.0, React 19, TypeScript, Tailwind and the existing Base UI components. Prisma 7 connects to hosted PostgreSQL; Supabase remains the identity provider. Active access is limited to authorized TWD Admin and GM profiles. Retired SLW/viewer identities remain for attribution.

New files already used the configured backend filesystem, with content inspection, a 20 MiB limit, mandatory ClamAV scanning, immutable version keys, SHA-256 checks, private delivery and reversible document trash. Historical attachments still reference their original private Supabase objects. No historical files were copied or deleted during this task.

Before this change, project creation required percentage baselines, project completion depended on published 100% progress and no outstanding internal drafts, dashboards rendered progress analytics, and project details exposed a Progress Updates tab. Reports, reviews, attachments, pinned document evidence, date revisions and audit records were interrelated. Removing only navigation would have left operational mutation services and completion dependencies.

The redesigned workflow is:

```mermaid
flowchart LR
  SLW[SLW provides project documents] --> U[Authorized Admin or GM selects a project and uploads]
  U --> V[Backend validates and scans the file]
  V --> F[Immutable central local file]
  F --> M[Database version metadata and durable description job]
  M --> E[Local text extraction or OCR]
  E --> D[Saved content excerpts or manual fallback]
  D --> R[Review description, preview, download and retain versions]
  M --> O[Dashboard reflects real records]
```

Both client PCs communicate with the same backend. Files are not permanently stored in browser localStorage or arbitrary browser folders. The configured development host is this Mac, at `http://localhost:3000` and its current LAN address. Dedicated-PC production service setup, HTTPS and physical two-PC acceptance remain deployment work. Hosted authentication/database access still requires connectivity.

## B. Removed features and preserved history

Removed the active `/reports` and `/review` page trees, report creation/edit/publication/revision actions, review queue/decision services, draft evidence-link mutations, old attachment upload/delete actions, progress workspace helpers and components, percentage baseline editor/chart, progress-only dashboard components, monitoring calculations and their obsolete tests. These routes are intentionally retired; they are absent from the final production route manifest.

Removed Progress Updates navigation, project tabs, baseline inputs, progress charts, draft/ongoing/completed dashboard metrics, official-update feeds, overdue-period UI, progress dashboard activity, and obsolete onboarding/completion text. No progress-specific notification service was found in the current codebase.

Project creation now accepts the established information, contractor, budget and dates without generating percentage targets. Metadata updates never mutate retained baselines. Original date preservation remains for projects with historical reports. Admin completion requires a recorded reason and completed milestones; it does not require a percentage or publication. GM/Admin account and archive/restore responsibilities remain.

Historical records are available through **Project → Activity History → Retained historical records**, and through original-record links beside historical document attachments. The read-only routes are `/history/projects/[id]` and `/history/reports/[id]`. They retain all historical statuses/origins, original figures, narrative, attribution, review decisions and pinned evidence. No operational report-writing service remains.

The configured database was compared with the pre-migration backup by original primary keys:

| Entity | Before | After | Missing original IDs |
| --- | ---: | ---: | ---: |
| Users | 6 | 6 | 0 |
| Projects | 5 | 5 | 0 |
| Historical percentage targets | 15 | 15 | 0 |
| Historical reports | 12 | 12 | 0 |
| Historical attachments | 8 | 8 | 0 |
| Review decisions | 12 | 12 | 0 |
| Repository documents | 0 | 0 | 0 |
| Document versions | 0 | 0 | 0 |
| Activity logs | 171 | 171 | 0 |

No database tables, relationships, records, original files or version bytes were deleted.

## C. Implemented features

### Local automatic descriptions

Every successful local upload without a manual entry queues description extraction for that **specific version**. Replacements queue new work without copying or modifying the previous version’s description. Manual upload entries are stored as manual descriptions and deliberately preserved.

Local processing uses Python’s standard library for bounded DOCX/XLSX ZIP/XML inspection, Poppler for PDF text/rasterization and Tesseract for image/scanned-PDF OCR. No paid AI, external document-analysis API, generative model, macro execution, spreadsheet formula execution or image-subject guessing was added. Descriptions quote up to three meaningful excerpts from actual extracted content, prioritizing subject and project/contract/purpose/amount/date information. They are extractive descriptions, not a guarantee of complete semantic interpretation.

Supported behavior:

| Format | Processing and limits |
| --- | --- |
| PDF | Text from at most the first 10 pages; low-text PDFs fall back to OCR of at most the first 3 pages. |
| DOCX | Paragraph text from the document XML. |
| XLSX | Displayed strings/cached values from at most 5 sheets, 200 rows per sheet and 20 cells per row; workbook relationships are resolved. Formulas are not evaluated. |
| JPEG, PNG, WebP | English OCR of readable text. Photographs without reliable text require a manual description. |

Extracted text is capped at 24,000 characters. Office packages are limited to 2,000 entries/32 MiB expanded content, with bounded XML entries and compression ratios. XML declarations containing DTDs/entities are rejected, including null-interleaved declarations. OCR refuses raster dimensions over 20 million pixels or an edge over 12,000 pixels. Child tools have timeouts and CPU/output bounds; Linux also applies address-space limits. The processing subprocess has a 100-second timeout. This Python resource-limit implementation is configured and verified on macOS; a Windows backend needs a compatible resource-limiting worker or must use manual fallback until validated.

Content is verified against the immutable size/hash before processing. Private scratch copies are removed after processing; stale scratch directories older than one hour are reaped after process interruption. Paths and extracted errors are not exposed to browser users. Extractor child processes receive only tool configuration and locale/path settings, not inherited application credentials. They still run under the backend service account; this is bounded processing, not a full OS/container sandbox. Encrypted, oversized, unsupported or malware-rejected uploads remain governed by the existing fail-closed upload pipeline.

Descriptions appear in the repository and per-version details. Both Admin and GM can edit descriptions on available, non-trashed versions in non-archived projects. Other document title/category/trash operations remain Admin-only. Manual edits are audited, revision checked, and invalidate an in-flight worker token. A worker cannot overwrite a concurrent manual edit. Automatic failure preserves any prior description and never changes the file state or current version.

Statuses are Pending, Processing, Generated, Manual and Unavailable. Details offer manual editing, retry for unavailable local automatic descriptions, status refresh and bounded polling. Polling pauses while an editor is focused or a description textarea has unsaved changes. Historical pre-existing versions are not silently backfilled; a user can request extraction or add a manual description.

### Durable processing

A successful upload schedules bounded work using the installed Next.js `after` API, after the upload response. Document reads also kick a queued job. Jobs are stored in PostgreSQL, atomically claimed with `FOR UPDATE SKIP LOCKED`, and resumed if a Processing lease is older than five minutes. The claimed token must still match when the result is committed.

For unattended backlog recovery on the dedicated PC, supervise the operator worker alongside the application:

```sh
npm run descriptions:work -- --watch
```

A one-shot run processes up to 20 jobs:

```sh
npm run descriptions:work
```

The one-shot worker was run against the configured database and found zero pending jobs. No OS auto-start service was installed in this task. Upload-triggered processing works without that service; the supervised worker is needed to drain unattended backlogs and recover jobs without someone opening the application.

### Dashboard and UI

| Before | After | Why |
| --- | --- | --- |
| Progress portfolio, charts, draft counts and update feeds | Total Projects, Total Documents, Recent Uploads and Documents by Category | Supports the document-management workflow. |
| Four project tabs including Progress Updates | Overview, Documents and Activity History | Keeps project work together with clear document access. |
| Percentage baseline entry and publication prerequisites | Project metadata, milestones and recorded completion reason | Allows project management after retiring progress publication. |
| Files without descriptions | Per-version excerpts, processing/fallback status and manual edits | Makes files easier to identify while preserving source accuracy. |
| Historical links to active report pages | Separate read-only retained-record views | Preserves access without an obsolete operational workflow. |

The existing white sidebar, TWD palette, typography, button/select components, focus treatment, mobile drawer and theme support remain. Summary cards have icons and clear link affordances. Recent uploads use responsive rows with explicit View/Download actions. Category counts use compact labelled bars and filtered repository links. Loading, empty states and the existing protected route error boundary remain.

## D. Dashboard verification

- **Total Projects:** direct project count across all statuses, including archives. Configured database result: **5**.
- **Total Documents:** logical, non-trashed repository documents with a successful READY version and an established current version number. Versions are never separately counted. Configured database result: **0**.
- **Recent Uploads:** a lateral query selects each eligible document’s latest successful version, ordered by upload timestamp and version ID, capped at 6 documents. Failed attempts, pending uploads and trashed records are excluded. Rows include current document title/project/category, version uploader/time, details and protected download links.
- **Documents by Category:** grouped document counts use the same stored-document filter as Total Documents. Labels come from the configured Contracts, Plans, Reports, Photos and Other documents categories, including zero counts. Category sums equal the document total within the same snapshot.
- The four reads use one repeatable-read transaction; no cross-user dashboard cache or client mock data was introduced. No progress queries remain in dashboard reads. Unused report/target counts and baseline selections were removed from project list/details queries.

The existing **8 historical attachments are separate records**, not repository documents; they were not silently imported or counted as new documents. They remain accessible from their project’s Documents section and retained records. This explains why the current repository total is zero.

An isolated migrated database verified that two successful versions count as one document, Recent Uploads contains one latest-successful row, archived projects remain included, failed-only documents are excluded, trash removes a document from totals/recent/category counts, and re-categorization changes both the category summary and recent row.

## E. Technical changes and migration

### Added

- `lib/server/documents/description-processing.mjs`: extractive selection, private scratch handling, verified CLI reads and durable queue processing.
- `lib/server/documents/descriptions.ts`: bounded web-triggered worker and cache refresh.
- `scripts/extract-document.py`: bounded local extraction/OCR.
- `scripts/description-worker.mjs`: one-shot/supervised worker entry point.
- `app/(app)/documents/_components/description-status.tsx`: status, bounded refresh and manual-edit-aware polling.
- `lib/server/history/queries.ts`, `app/(app)/history/projects/[id]/page.tsx`, `app/(app)/history/reports/[id]/page.tsx`: read-only retained history.
- `prisma/migrations/20261011120000_document_descriptions/migration.sql`.
- Description/history tests, replacement dashboard tests and this report.

### Updated

- Prisma DocumentVersion schema and generated client: description, state, source, updated timestamp, revision, lease token/start and safe failure reason.
- Document actions, metadata selections, upload form, repository and per-version details.
- Dashboard page/loading/query service.
- Sidebar layout/icon map and project workspace/navigation/history.
- Project creation/edit schema/actions/forms/query selections, completion rules and lifecycle explanations.
- Entitlements, sign-out/account wording and login guide/FAQ.
- `package.json` worker command, `.env.example`, protected local extraction configuration and current documentation.
- Existing upload, project authorization/lifecycle/workspace and document query tests.

### Deleted operational groups

- `app/(app)/reports/**`, `app/(app)/review/**`.
- Progress-only `app/(app)/dashboard/_components/**`.
- Project `progress-records`, `baseline-editor` and `baseline-chart` components.
- `lib/server/reports/**`, `lib/server/review/**`.
- `lib/server/attachments/actions.ts` and obsolete attachment-mutation tests; protected historical attachment reads/delivery remain.
- `components/document-evidence.tsx`, `metric-delta.tsx`, `review-trail.tsx`, `report-status-badge.tsx`.
- `lib/monitoring.ts`, `lib/report-fields.ts`, `lib/review-rules.ts`, `lib/types/reports.ts`, and obsolete progress-only tests/performance checks.

No unrelated working-tree changes were reverted. The repository already contained earlier approved restructuring/UI changes before this task; a whole-worktree Git diff includes those earlier changes too.

### Migration safety and backup

The additive migration was rehearsed against isolated PostgreSQL-compatible storage with all prior migrations. Existing immutability, evidence ownership, checksums and soft-delete recovery checks passed. It adds only version description columns, a description-state/length check and queue/recent-upload indexes. Historical versions default to Unavailable with a null description. It does not drop enums, tables, columns, relationships or data.

A private public-schema PostgreSQL custom backup was completed **before** applying the migration:

`/Users/dan/TWD-System/Backups/before-document-descriptions-20261011.dump`

Backup directory mode is 0700; dump mode is 0600. A primary-key preservation comparison is saved beside it as `document-description-preservation-check.json`. The migration and Prisma Client generation completed successfully. The local development server was restarted to load the regenerated client.

Rollback should keep these additive columns and retained history while deploying compatible code; do not drop description metadata or restore over the live database casually. Rehearse any backup restore into a fresh isolated database first. The backup covers the public application schema/data, **not** Supabase identity objects or file bytes. This same-host pre-migration dump is a recovery precaution, not a replacement for scheduled off-device database/filesystem backups.

### Local tools and environment changes

Configured private environment variables: `DOCUMENT_PYTHON`, `DOCUMENT_PDFTOTEXT`, `DOCUMENT_PDFTOPPM`, `DOCUMENT_TESSERACT`. Tool paths are deployment configuration, not hardcoded application storage destinations. Existing storage/scanner/auth/database credentials remain in their protected environment configuration.

Installed Poppler 26.10.0 and Tesseract 5.5.3 through Homebrew, with English OCR data. Updating libpq to 18.6_1 for backup tooling also triggered Homebrew’s automatic dependent upgrades, including PHP 8.5.11_1, PHP 8.2.34_1 and Composer 2.10.3. That wider dependent upgrade was an unintended consequence; it should have been disabled. No PHP/Composer service-start commands were run. No new npm runtime dependencies or paid services were introduced for this task.

## F. Testing results and remaining limits

Passed:

- **376 hermetic tests across 30 files**: authorization, upload safety/idempotency, description editing/concurrency/manual preservation, extraction selection/fallback, dashboard boundaries, retained-history reads, project lifecycle, navigation, account/recovery and existing component tests.
- ESLint and final Next.js production compilation/type checks.
- All-migration rehearsal with existing historical/version immutability and evidence-ownership checks.
- Real extraction fixtures for PDF, DOCX, XLSX, PNG, JPEG and WebP; actual scanned-PDF rasterization/OCR.
- **23 additional isolated checks** for actual formats, blank-photo fallback, unsafe XML, missing OCR, saved descriptions across database restart, stale lease recovery, concurrent manual edits, checksum failures and retained prior descriptions.
- Integrated Admin upload → GM protected download → GM replacement, using real ClamAV, local files and an isolated disk-backed migrated database. It verified per-version descriptions, old bytes after replacement/restart, denied roles/unauthenticated access, type/size rejection, scanner outage, dashboard version deduplication, archive counting, failed-only exclusion, trash and category changes.
- Isolated jsdom upload form checks: editable setup guidance, file validation/name/size, multipart submission, pending indicator, failure recovery, success and Cancel reset.
- Configured-database read-only counts and pre-backup ID preservation comparison.
- Dev server restarted and reported Ready on port 3000.

Failures found and corrected during verification: worker audit entries initially lacked required organization attribution; temporary integration fixtures also needed correct request-context mocking and multi-statement execution. Final tests passed after corrections. No unresolved application test failure is being presented as successful.

Not verified or not completed:

- Signed-in live-browser layout, keyboard/contrast acceptance, mobile viewport behavior and actual physical Admin/GM PCs over LAN. Isolated rendering/form checks do not prove these.
- Real Supabase login/invitation/recovery delivery was not exercised end-to-end in this task; existing authentication tests passed and these services were preserved.
- No unattended worker/service auto-start, scheduled scanner signature updates, off-device backup schedule, restore drill, TLS deployment or production cutover was installed.
- OCR can misread text; excerpts are intentionally labelled and require review. Bounds can omit later pages/sheets/content. Photos without readable text use manual descriptions; spreadsheet dates/numbers may be cached/raw displayed values rather than formatted Excel presentation. English OCR is installed; other OCR language packs are not.
- Local storage and descriptions depend on the backend being online; hosted identity/database dependencies remain. Historical provider downloads retain their original cloud dependency.
- Production should supervise the queue worker, keep scanner signatures current, and back up the database and immutable files together to separate protected media. The existing repository operator guide remains the recovery reference.

Tests reduce risk; this report does not promise that every possible production/browser error has been eliminated.
