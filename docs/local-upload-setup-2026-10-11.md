# Working central document uploads — 11 October 2026

## Root cause and resulting behavior

The upload Server Action, document metadata/version tables, private delivery routes and filesystem adapter already existed. The current `.env.local` had no `DOCUMENT_STORAGE_ROOT` or `DOCUMENT_SCANNER_EXECUTABLE`, and ClamAV was absent. The UI checked only whether those two strings were present and disabled the entire form. This was an intentional safety gate awaiting deployment setup, not browser inability to select a file.

This change configures the current macOS backend, retains mandatory scanning, and replaces the environment-string UI gate with a server filesystem/executable readiness probe. Users can prepare metadata/file selection during an outage and receive an actionable, safe server error on submission. Missing setup is checked before creating document/version records. The probe does not promise a scanner is operational: the operator self-test verifies that, and every actual upload must pass a real scan.

The latest request explicitly authorizes GM as well as Admin uploads and replacement versions. This supersedes the previous Admin-only upload permission. GM does not gain project/progress editing or document metadata editing, trash or restore permissions. Authentication still requires an active TWD account through the existing Supabase/session guards.

| Action | Admin | GM |
| --- | --- | --- |
| Upload to an ongoing/completed project | Yes | Yes |
| Upload replacement with reason and expected current version | Yes | Yes |
| Search, inspect, preview/download available files | Yes | Yes |
| Edit title/category; trash/restore document | Yes | No |
| Upload to an archived project | Restore project first | Restore project first |
| Publish official progress | Yes | No |

## Current backend configuration

ClamAV 1.5.4 was installed with Homebrew. Official daily/main/bytecode databases were downloaded using FreshClam. No application dependency, schema change, historical data deletion or cloud-file migration was needed.

The three server-only settings added to the existing ignored `.env.local` are:

```dotenv
DOCUMENT_STORAGE_ROOT="/Users/dan/TWD-System/Uploads"
DOCUMENT_SCANNER_EXECUTABLE="/opt/homebrew/bin/clamscan"
DOCUMENT_SCANNER_DATABASE="/Users/dan/TWD-System/Scanner/database"
```

The root and scanner directories use owner-only permissions. These are deployment configuration values, not source-code constants. The source also accepts `LOCAL_UPLOAD_DIR` as an alias; if both root variables are set, they must identify the same directory. Backend service accounts need read/write/traverse access. Windows deployments must apply equivalent private NTFS ACLs.

To use the changes in the current development environment:

1. Restart the existing terminal dev process: stop it with Ctrl+C and run `npm run dev` from this checkout. This ensures the process uses the new environment and code.
2. Sign in as Admin or GM. Open Projects → project → Documents → Upload document, or use Documents → Upload document → select project.
3. Choose a file, title and category, then submit. After the safety check, the document appears in the shared repository. Open its details to preview, download or upload a replacement.
4. Run `npm run storage:check` whenever the storage volume, scanner installation, signatures or backend service account changes.

The current machine must remain the backend while these paths are in use. If a different dedicated PC is chosen, install/setup there and change these values there. Neither browser PC needs direct access to the storage folder.

## Exact setup on another backend PC

1. Install Node compatible with this project's engines and install/build the existing application. Retain its protected database/auth settings. Install ClamAV `clamscan` and `freshclam` for that OS. Official instructions: [ClamAV installation](https://docs.clamav.net/manual/Installing/Packages.html).
2. Choose a private directory outside the application checkout, public folders and sync folders. Create its parent as the backend service account. For example, on macOS/Linux:

   ```sh
   mkdir -p "$HOME/TWD-System/Scanner/database"
   chmod 700 "$HOME/TWD-System" "$HOME/TWD-System/Scanner" "$HOME/TWD-System/Scanner/database"
   command -v clamscan
   command -v freshclam
   ```

3. Set `DOCUMENT_STORAGE_ROOT` (or `LOCAL_UPLOAD_DIR`) to the chosen absolute upload directory. Set `DOCUMENT_SCANNER_EXECUTABLE` to the absolute `clamscan` executable path. Set `DOCUMENT_SCANNER_DATABASE` if using a private signature directory. Examples on Windows are `D:/TWD-System/Uploads` and the absolute path to `clamscan.exe`; examples are not mandatory folder names. Never prefix these settings with `NEXT_PUBLIC_`.
4. Create a protected FreshClam configuration file. Use the actual chosen signature directory:

   ```text
   DatabaseDirectory /absolute/private/signature-directory
   DatabaseMirror database.clamav.net
   Checks 12
   ```

5. Download/update signatures using `freshclam --config-file=/absolute/path/to/freshclam.conf`. Install the OS-supported FreshClam updater service or a scheduled updater running under the backend service account. Do not run a daemon and scheduler against the same database concurrently. [ClamAV signature management](https://docs.clamav.net/manual/Usage/SignatureManagement.html) explains the updater and its configuration.
6. Run `npm run storage:check -- --init`. This creates the configured root with 0700 permissions when absent and verifies existing roots without changing their ACLs. It verifies atomic hard-link/no-overwrite behavior, accepts a clean PDF, and requires rejection of the inert EICAR antivirus test string. Only its unique temporary probe directory is removed; application data is never accessed. Existing roots with permissive POSIX permissions fail until the operator restricts them.
7. Build and start the backend service. For LAN production, terminate HTTPS at a reverse proxy with a certificate trusted by both PCs. Permit multipart request bodies above 20 MiB plus overhead and allow enough proxy timeout for scanning. Match the app URL/auth callbacks to that HTTPS endpoint. Restrict the backend port/firewall to the reverse proxy/internal network. This task did not provision a production TLS certificate, reverse proxy or firewall.
8. Configure a nightly consistent database/filesystem backup on separate encrypted media using the existing [deployment/backup guide](internal-repository-deployment.md). This task does not install or claim a backup schedule or off-site copy.

Current updater command:

```sh
/opt/homebrew/bin/freshclam --config-file=/Users/dan/TWD-System/Scanner/freshclam.conf
```

A persistent updater service/schedule is not installed by this change. Configure it before production operation. Scanning rejects signatures more than three days old; losing the update connection must not silently disable safety checks.

## Central file flow and security

```mermaid
flowchart TD
  A[Admin or GM browser selects a file] --> B[Authenticated Server Action on backend PC]
  B --> C[Validate role, project, title, size, content type and extension]
  C --> D[Create pending immutable version metadata]
  D --> E[Write private staging file]
  E --> F{ClamAV safety check succeeds?}
  F -- No --> Q[Quarantine attempt; retain previous available version]
  F -- Yes --> G[Verify staged SHA-256 and size]
  G --> H[Atomic no-overwrite final file]
  H --> I[Mark version ready, set current version and audit]
  I --> J[GM and Admin use authenticated preview or download routes]
```

Files are transmitted in a multipart Server Action request, with the existing Next.js request size limit derived from the 20 MiB file ceiling plus 1 MiB overhead. Production transport must use HTTPS; localhost development HTTP is not evidence of encrypted LAN transport.

Final keys retain the existing pattern `Projects/<project-id>/<category-folder>/<document-id>/<random-version-id>.<inspected-extension>`. The original sanitized filename is metadata, not a path. The database holds version/uploader/date/type/size/checksum and a relative key. It stores no browser-selected filesystem path and no document binary. Duplicate names get independent document/version IDs. Absolute paths remain backend/operator settings and are not returned in document responses.

The server inspects actual signatures/container types through `file-type` and checks the extension and any declared MIME. PDF, JPEG, PNG, WebP, DOCX and XLSX are supported. Empty, oversized, unsupported/disguised or mismatched files are rejected. Scanning also rejects encrypted content and content exceeding inspection limits. Scan execution uses `execFile` with fixed argument arrays, no shell, a 60-second timeout and bounded output. Nonzero exits/timeouts never publish files. Signature freshness is enforced by ClamAV. Office documents download rather than execute/render server-side; PDF/raster preview retains private/no-store, nosniff, sandbox CSP and checksum-verified authorized delivery.

Created directories are 0700, files 0600; path segments/parents and symlinks are checked. Staging write failures attempt to remove incomplete bytes. Interrupted/quarantined operations and metadata remain visible to the operator recovery tools; no automatic deletion of historical attempts is introduced. Finalization refuses overwrite. Post-scan checksum verification guards publication of changed staged bytes. The current version advances only after successful finalization and audit transaction. Published evidence continues to pin its original version.

The backend/scanner computer must be online for new uploads and local file retrieval. Auth and PostgreSQL remain the existing hosted services; this change makes documents local, not the whole platform offline-capable.

## UI review

| Before | After | Why |
| --- | --- | --- |
| Missing configuration disables every input | Editable preparation form with actionable setup notice and server preflight | Setup outages do not hide the workflow or bypass scanning |
| Plain file picker with little feedback | Picker and drop zone, filename/size summary, remove action, title default | Makes the selected file clear before submission |
| Button text alone signals pending work | Busy fieldset, indeterminate progress and status message | Accurately indicates processing without inventing transfer percentages |
| Generic failure and disabled form | Controlled metadata retained, clear error and retry instruction | Users can recover without retyping the report details |
| No cancel action | Cancel clears the prepared selection/metadata when idle | Supports correcting or abandoning an unsubmitted upload |

The progress indicator is indeterminate because the existing Server Action does not expose byte-transfer progress. Cancel clears prepared input; it is disabled during submission and does not pretend to abort an already-running server transaction.

## Files changed in this task

- `lib/server/documents/storage.ts`: readiness, scan policy/configuration, staged symlink checks, bounded delivery size, incomplete-write cleanup.
- `lib/server/documents/runtime.mjs`: shared root alias and ClamAV argument configuration for web backend/operator tools.
- `lib/server/documents/actions.ts`: GM/Admin upload authorization, preflight, post-scan verification, clearer filesystem errors and stricter retry identity.
- `lib/documents.ts`, `lib/entitlements.ts`: shared upload eligibility and accurate GM permissions.
- `app/(app)/documents/_components/upload-form.tsx`, new `upload-fields.tsx`: server readiness plus interactive upload UI.
- `app/(app)/documents/_components/document-repository.tsx`, `app/(app)/documents/[id]/page.tsx`: GM upload/replacement access; Admin management retained.
- `scripts/storage-check.mjs`, `scripts/repository.mjs`, `package.json`, `.env.example`: self-test command and consistent scanner/root settings. Private `.env.local` receives actual local values; no credentials changed.
- `lib/server/documents/__tests__/actions.test.ts`, `storage.test.ts`, new `runtime.test.ts`: authorization, outages, corruption/full storage and configuration tests.
- Deployment/workspace documentation and this report.

## Verification and boundaries

- All 454 hermetic tests passed across 32 files; lint passed. Production Next.js build and TypeScript passed.
- Current backend operator self-test passed real disk/no-overwrite writes, real clean PDF scanning and real EICAR rejection. Probe files were cleaned up.
- An additional isolated flow used the actual upload action/storage/inspection/scanner/delivery code, a disk-backed PostgreSQL-compatible PGlite database with every repository migration, and a test SQL facade implementing the Prisma calls. Admin upload, GM protected download, GM replacement with original bytes retained, blocked retired roles/unauthenticated delivery, unsupported/oversized input rejection, missing-scanner preflight and retrieval after database close/reopen passed. Synthetic users/auth and the SQL facade replace live Supabase sessions/Prisma transport. The temporary database/files were removed. No production records were created or deleted by tests.
- Isolated jsdom component checks passed setup notice/editability, rejected extension, filename/size, title default, actual form field payload construction, pending state/progress, failed-action metadata recovery, same-file retry identity retention, success and cancel reset.
- One initial scanner attempt timed out while the production build was running concurrently; publication failed closed. The full isolated flow passed when rerun after the build. Reserve CPU/memory for the scanner and monitor timeouts on the dedicated PC; do not remove the timeout or scanner to work around resource pressure.
- A final build attempt encountered a development-generated route type file being rewritten by the concurrently running dev server. The completed file was valid and the rerun passed. Build deployment artifacts with the development watcher stopped or in a separate checkout to avoid this generated-file race.
- Not verified: signed-in live browser appearance, actual two-PC LAN transfer, trusted HTTPS, production proxy limits, actual Supabase-authenticated full upload, Windows ACLs/scanner execution, scheduled signature updates/backups or power-failure restore. Complete those deployment acceptance checks on the designated PC. No claim of a completely bug-free system or production-ready LAN deployment is made.
