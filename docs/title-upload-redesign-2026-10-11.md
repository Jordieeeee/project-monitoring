# Title upload and file-type redesign — 11 October 2026

This report describes the latest implemented changes. Earlier document-management and architecture reports remain historical context. Existing dirty worktree changes were retained.

## A. Removed UI

| Before | After | Why |
| --- | --- | --- |
| Select Project → Continue → upload | One form with required Project Title and Document Title | Upload directly, creating or reusing the correct project |
| Project and Category dropdown filters | One styled File Type dropdown | Filter by validated file metadata |
| Required Category in upload and category editing in details | No category input or category payload | No manual classification is required |
| Dashboard Documents by Category | Documents by File Type | Count the format of the current available version |
| Upload action repeated while the upload form is open | The form’s upload action remains available | Reduce duplicated actions |
| Contract-heavy project list | Title, Date Created, Documents, Created By, Status, Actions | Make document organization visible; contractual details remain in project details |

The existing white sidebar, blue palette, responsive controls, file picker/drop zone, pending/error feedback, unsaved-change handling and project archive/restore controls remain.

## B. New functionality and workflow

**Documents → Upload document → Project Title → Document Title → choose/drop file → optional Description → Upload document.** There is no project picker, Continue step or Category field. The success notice confirms the saved document and automatic project creation when applicable.

Both authorized GM and Admin users retain uploads and replacements. Uploading can automatically create a title-only project for either role. Manual project creation, editing project details/milestones/completion, document title editing and trash management retain their existing Admin restrictions. GM account management and archive/restore responsibilities remain unchanged.

The backend checks file size, content signature, extension/MIME agreement, storage capacity and scanner readiness. New document bytes are staged privately, scanned and checksum-verified **before** automatic project creation. A transaction then resolves the exact normalized title, locks the existing project or creates one, creates document/version metadata, finalizes the immutable local file, advances the current version and writes audit entries. Metadata becomes visible together at transaction commit.

Title identity is defined once in PostgreSQL: canonical Unicode NFC, case folding and repeated whitespace normalization. It does not remove punctuation or perform fuzzy matching. `New Balete Project` and `NEW  BALETE PROJECT` reuse one project; `New Balete Project II` remains distinct.

A transaction-scoped advisory lock serializes matching titles. A database trigger guards every project insert/rename against new normalized duplicates, including fixture or maintenance inserts. Existing historical duplicates are retained. A global upload to an ambiguous existing title is rejected with guidance; opening the intended project’s Documents tab fixes association to that project ID. Scoped and replacement uploads display the project title as read-only and never move an existing document between projects. The locked project title is rechecked to reject a concurrent rename. Archived records must be restored before upload.

Retries preserve operation IDs and validate uploader, project association, title/content identity for new documents. The operation ID is unique in the database. A repeated confirmed operation returns the already-saved result instead of adding another project/document.

Automatically created projects have unset location, contractor, budget, start and target completion dates. No fabricated dates, zero budget or placeholder business values are inserted. An Admin can supply verified details using the existing Edit project form. The project list and details render unset values safely. Project document counts include non-trashed documents with a current available version, counting replacements once. Historical report attachments remain separately discoverable in their project.

## C. Updated functionality

### File-type filtering

The repository has **Search | File Type | Search | Reset | Admin Trash**. Supported types are All Files, PDF, Word (DOCX), Excel (XLSX), Images (JPG/JPEG/PNG/WebP). Search and type share the same query. Selecting a type or Trash submits automatically through `next/form`; Search also uses client-side navigation. Reset uses a Next Link and clears search, type, trash and pagination; a project workspace retains its project/tab context.

Filtering uses the current READY version’s validated MIME metadata. It does not inspect titles or historical categories. Uppercase/lowercase extensions are validated consistently by the backend. Failed replacement attempts cannot change the file type of the previous current available version. GM cannot widen discovery to trash using a forged query parameter. Historical attachments remain separate and are explicitly outside the repository type filter.

A database-maintained `Document.currentMimeType` projection makes filters and counts indexable. Triggers derive it from `currentVersionNo` and a READY `DocumentVersion`, synchronize version-state changes, and override attempts to supply a different MIME value. Browser/action input cannot set the projection independently.

### Dashboard

Total Projects, Total Documents, Recent Uploads and Documents by File Type use database records. PDF/Word/Excel/Images counts derive from the current MIME projection, rather than categories or filename text. Recent uploads use current READY versions and retain uploader/time/project links. Historical versions, failed-only attempts and trash do not inflate stored-document counts. Every successful upload revalidates Projects, Documents, Dashboard and its project/document pages.

### Descriptions and versions

Local extraction and configured OCR continue after successful uploads through the existing durable description queue. Manual descriptions are preserved; authorized users can edit descriptions per version with optimistic concurrency and audit history. No paid service was added. Extraction errors do not undo a successful upload; unreadable content uses the existing manual fallback without inventing information. Description accuracy still needs user review. The existing bounded local extraction is extractive, rather than a semantic language-model summary.

Replacement reason, current-version concurrency checks, quarantine/reconciliation, immutable old versions, private delivery, checksum verification and authorization remain enforced. Category columns and category-based historical storage references are retained. New paths organize validated formats: `Projects/<project ID>/<PDF|WORD|EXCEL|IMAGES>/<document ID>/<unique version ID>.<extension>`. Existing files were not moved.

### Interrupted uploads

Ordinary new-upload failures roll back project/document/version/audit rows and remove only that request’s unpublished temporary bytes. Final bytes are never deleted on an ambiguous database commit failure: deleting them could destroy a successfully committed document. An interrupted process or failed commit can leave unreferenced immutable files. `npm run repository -- reconcile` now reports these and stale staging files read-only, bounded to 10,000 entries/100 individual reports. Operators must compare metadata and backups before recovery/cleanup; automatic deletion is deliberately absent. This is recoverable consistency, not a distributed atomic commit between PostgreSQL and a filesystem.

## D. Technical changes and data protection

### Frontend

- `app/(app)/documents/_components/upload-form.tsx`, `upload-fields.tsx`: single title-based upload form and canonical payload; category state/control removed.
- `document-repository.tsx`, new `document-filters.tsx`: remove selection/Continue and old dropdowns; responsive Next Form filtering and Reset.
- `app/(app)/documents/[id]/page.tsx`: file-type display, title-only editing, project-fixed replacement form.
- `app/(app)/projects/page.tsx`: creation date, current document count, creator and actions.
- Project detail/edit pages and `lib/periods.ts`: safe rendering/form defaults for unset upload-created project details.
- `app/(app)/dashboard/page.tsx`: file-type statistics and recent-format labels.

### Backend and routes

- `lib/server/documents/actions.ts`: authenticated upload dispatch, no required category validation, idempotency/content checks, title-only metadata editing, Projects revalidation.
- New `lib/server/documents/title-upload.ts`: scan-first title resolution and transaction, duplicate/rename/archive checks, audited project/document association.
- `lib/server/documents/queries.ts`, `lib/documents.ts`: current MIME discovery filters, shared format definitions, scoped project lookup.
- `lib/server/documents/storage.ts`: restricted cleanup of the request’s own transient staging file.
- `lib/server/dashboard/queries.ts`: current-MIME totals and current-version recent uploads in one snapshot.
- `lib/server/projects/queries.ts` and `actions.ts`: creator/count metadata and nullable existing-field comparisons; friendly duplicate-title validation.
- `scripts/repository.mjs`: read-only unreferenced-file inventory.

Upload/manage operations remain protected Server Actions. The existing `/documents/[id]/versions/[versionId]` delivery endpoint and `/attachments/[id]` historical delivery retain their authorization/security behavior. No new public API or direct filesystem URL was introduced. Progress Updates remains retired.

### Migration

`20261011140000_title_uploads` was validated in an isolated SQL database and applied to the configured PostgreSQL public schema after a private backup. It:

1. Allows the five established project-detail fields to be null for title-only records.
2. Adds the shared title normalizer, functional index and insert/rename duplicate guard. Existing duplicate records are neither merged nor deleted.
3. Adds/backfills `currentMimeType`, its synchronization triggers and an index.

Existing values, record IDs, relationships, document categories, immutable file references and historical records remain intact. The Prisma client was regenerated. No file migration or production hosting/configuration change was performed.

Backup: `/Users/dan/TWD-System/Backups/before-title-uploads-20261011.dump` (private public-schema backup, not Auth or document bytes; same host, not an off-device disaster recovery copy). Preservation result: `title-upload-preservation-check.json` beside it. Existing IDs remain: 6 users, 5 projects, 15 targets, 12 historical reports, 8 attachments, 12 review decisions and 171 audit rows. This environment had zero repository documents/versions; historical attachments were not auto-imported.

## E. Verification and remaining acceptance

- **390 tests across 31 files passed**, including new title-resolution transaction tests, ambiguity/archive/rename checks, staging cleanup, manual descriptions, retries and search/type authorization filters.
- ESLint, Prisma schema validation and production Next.js build passed, including TypeScript checking.
- Three isolated end-to-end suites passed against migrated disk-backed SQL storage, real local files and ClamAV. They verify automatic project creation/reuse; exact title duplicate prevention; distinct-title separation; simultaneous upload actions; historical duplicate rejection/scoped handling; transaction rollback after a forced post-file audit failure; archived-project rejection; operation retries; real uppercase PDF/DOCX/XLSX/image uploads; MIME projection protection; dashboard counts; saved descriptions; GM retrieval/replacement; byte-for-byte old version retention; restart persistence; denied roles; invalid type/size and scanner outage.
- Isolated jsdom verified required editable Project Title, Document Title, absence of selection/Continue/category payload, canonical multipart fields, file validation, pending/error/retry/success and Cancel reset. This does not establish visual layout or live browser transport.
- Read-only **actual Prisma + configured PostgreSQL** verification passed for advisory-lock return deserialization, normalized title resolution, project creator/document-count projections and current-MIME grouping. The end-to-end SQL tests use an adapter facade and synthetic identity, not real Supabase sessions.
- Read-only reconciliation found zero unreferenced files in configured storage. Database preservation checks found no missing historical IDs. No existing physical files were migrated or deleted.

**Remaining acceptance:** a real Admin/GM login, live-browser visual/responsive interaction and upload from one physical PC followed by retrieval on the second PC were not exercised. Dedicated-PC HTTPS, scanner/description worker scheduling and separate backup/restore remain operational deployment responsibilities described in the existing deployment guide. No claim of zero possible bugs or completed physical LAN/production acceptance is made.
