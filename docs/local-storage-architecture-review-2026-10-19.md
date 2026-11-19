# Local document storage — architecture review and plan (19 October 2026)

**Status (updated 19 October 2026, later the same day): approved and implemented.** Stage 1
(steps 1–9) is done and verified. Stage 2 — local PostgreSQL and local sign-in — is built and
rehearsed against a local stand-in for Supabase; the live cut-over and the retirement of
Supabase and Resend are operator steps in [`deploy/README.md`](../deploy/README.md) §10 and have
**not** been run. The analysis below is kept as written.

*Original status: analysis and planning only. No application code was changed to produce this report.*
Every "verified" statement below cites the file it was read from. Statements marked
*assumption* or *unverified* were not confirmed against the code, the database or the client.

---

## 0. Headline

1. **Local document storage already exists in this codebase and is well built.** New
   documents are written to a private folder on the backend PC, malware-scanned with
   ClamAV, checksummed, stored under server-generated names, and served only through an
   authenticated route. The October 11 work did this. The remaining job is mostly
   *deployment, hardening and backups*, not a storage rewrite.
2. **The system is not yet free of mandatory cloud services.** Sign-in (Supabase Auth),
   the database (Supabase-hosted PostgreSQL), account e-mail (Resend through Supabase) and
   8 historical attachments (Supabase Storage) are still cloud-hosted. If the office
   Internet connection drops, nobody can sign in or open a page, even though the files
   sit on the office PC.
3. **Recommendation:** one designated office PC serving the existing web app to the
   GM's and Admin's browsers over the office LAN (Option B, keeping the current web UI, as in Option D).
   Deliver it in two stages. **Stage 1** deploys and hardens what exists. **Stage 2**
   moves PostgreSQL and sign-in onto the same PC, removing Supabase and Resend entirely.
   The two cannot be split further, because the app reads and writes Supabase's `auth`
   schema through its own database connection (see §3, R1).
4. **Not recommended:** a desktop (Electron/Tauri) package. Each install would hold its
   own separate repository, so the GM and Admin would stop sharing documents.

---

## 1. Existing system architecture (verified)

| Layer | What is actually there | Evidence |
|---|---|---|
| Frontend | Next.js **16.4.0** App Router, React 19.2.4, Tailwind 4, Base UI | `package.json` |
| Backend | The same Next.js process. No separate API server. Mutations are Server Actions (`'use server'`); file delivery is a Route Handler on the Node runtime | `lib/server/documents/actions.ts:1`, `app/documents/[id]/versions/[versionId]/route.ts:5` |
| Database | **Supabase-hosted PostgreSQL** via Prisma 7.9.1 + `@prisma/adapter-pg`. Pooled URL on port 6543, direct URL on 5432. Both hostnames are Supabase's; values not printed | `.env.local` (hostnames classified only), `prisma.config.ts`, `lib/prisma.ts` |
| Schema | 11 migrations. Document tables: `documents`, `document_versions`, `report_documents`, `project_milestones`. Historical: `progress_reports`, `attachments`, `review_actions`. RLS enabled, deny-all | `prisma/schema.prisma`, `prisma/migrations/` |
| Authentication | **Supabase Auth (cloud).** The browser calls Supabase directly to sign in. Every request re-validates with Supabase. Invites and password recovery are e-mailed by Supabase | `app/login/page.tsx:150`, `lib/auth.ts:18`, `lib/supabase/proxy.ts`, `lib/server/users/provider.ts:43` |
| Authorization | Only active **ADMIN** and **GM** users of the **TWD** organisation get in, checked in the proxy *and* in `getCurrentUser()`. Upload and replace: ADMIN + GM. Trash, restore and title edits: ADMIN only | `lib/internal-access.ts`, `lib/documents.ts:2`, `lib/server/documents/actions.ts:52,265` |
| Document storage (new) | **Local filesystem on the backend PC**, under `DOCUMENT_STORAGE_ROOT`, outside the code checkout (enforced) | `lib/server/documents/storage.ts:38-58`, `lib/server/documents/runtime.mjs:4` |
| Document storage (historical) | 8 report attachments still in the private Supabase Storage bucket `report-attachments`, served by 60-second signed-URL redirect | `lib/server/attachments/storage.ts:27,131`; count from `docs/document-management-redesign-2026-10-11.md` (not re-queried) |
| Malware scanning | ClamAV `clamscan`, mandatory, signatures must be ≤ 3 days old | `lib/server/documents/runtime.mjs:15-30` |
| Auto-descriptions | Local Python + Poppler + Tesseract OCR; no paid API | `scripts/extract-document.py`, `lib/server/documents/description-processing.mjs` |
| Operator tooling | `storage:check` (self-test), `repository inventory/import/copy/reconcile/backup`, `descriptions:work` | `package.json` scripts, `scripts/*.mjs` |
| Hosting today | Development server on this Mac, reached over **plain HTTP on port 3000** on the LAN. Previously Vercel, which cannot write to an office PC's disk. No service manager, HTTPS, firewall rule or scheduler is installed | `.env.local` (`NEXT_PUBLIC_SITE_URL` is a LAN `http://…:3000` address), `docs/internal-repository-deployment.md` |
| Third-party services in use | Supabase (Auth, Postgres, legacy Storage); Resend SMTP (configured inside Supabase, **testing mode**); ClamAV signature mirror (free) | code above; CLAUDE.md §4 for Resend status |

What exists on disk right now (this Mac): `/Users/dan/TWD-System/Uploads` holds **1** stored
document file. `/Users/dan/TWD-System/Backups` holds three database dumps taken before migrations,
on the **same disk** (90% full). No document file has an off-device copy.

---

## 2. Current storage workflow (verified)

**Where documents live today:** new documents are on the backend PC's local disk. Historical
attachments are in Supabase Storage. The database holds metadata only and never file
bytes. Nothing is written to a browser user's own computer except files they choose to download.

**Storage key** (relative, server-generated, never shown to the browser):

```
Projects/<project UUID>/<PDF|WORD|EXCEL|IMAGES>/<document UUID>/<version UUID>.<ext>
Staging/<version UUID>.part
```

Built at `lib/server/documents/actions.ts:175` and `lib/server/documents/title-upload.ts:50`. The middle
folder is the **file type** from `fileTypeFolder()` in `lib/documents.ts`. It is not the
category (see R5).

**Upload: new document** (`uploadDocument` → `uploadByTitle`)

1. `getCurrentUser()` + `assertRole(ADMIN, GM)`; at most 2 concurrent uploads per process (`actions.ts:51-58`).
2. Field checks; `operationId` makes a retried submission idempotent (`actions.ts:87-120`).
3. `uploadReadiness()`: storage root reachable and private, scanner executable present (`storage.ts:60`).
4. `inspectUpload()`: non-empty and ≤ 20 MiB; real type from magic bytes (`file-type`); extension and
   declared MIME must agree; filename sanitised; SHA-256 computed (`storage.ts:101-142`).
5. `stageFile()`: free-space reserve check; `O_CREAT|O_EXCL|O_NOFOLLOW`, mode 0600, `fsync` (`storage.ts:143-176`).
6. `scanStagedFile()`: ClamAV via `execFile` with no shell and a 60 s timeout (`storage.ts:177-197`).
7. Re-read and re-hash the staged bytes (`title-upload.ts:19`).
8. One transaction: advisory lock on the project title, find or create the project, create
   `Document` + `READY` `DocumentVersion`, then `link()` the staged file to its final key
   (atomic, refuses to overwrite), then write audit rows (`title-upload.ts:20-70`).
9. Staging file removed; description job queued.

**Upload: replacement version** writes a `PENDING` row first, then stage → scan → verify →
finalize, then a second transaction marks it `READY`, advances `currentVersionNo` and audits.
Any failure leaves it `QUARANTINED` for an operator (`actions.ts:131-253`).

**Retrieval** `GET /documents/:id/versions/:versionId`: `getCurrentUser()`, then only a
`READY` version in a non-trashed project (`queries.ts:154-188`). The file is opened with
`O_NOFOLLOW` and its size and SHA-256 are verified on the same handle (`storage.ts:208-234`).
Responses carry `private, no-store`, `nosniff` and a `sandbox` CSP, and support byte ranges.
PDF and images open inline; Word and Excel download. Preview and download are audited.
Historical `SUPABASE` versions redirect to a signed URL.

**Deletion** is soft only. ADMIN sets `documents.deletedAt` and can restore. Files are never
removed and there is no hard delete in the UI (`actions.ts:259-327`).

---

## 3. Identified problems

Severity uses the repository's convention: 🔴 critical · 🟡 concern · 🟢 minor.

### 🔴 R1. Sign-in and the database are still mandatory cloud services
- The browser signs in directly against Supabase (`app/login/page.tsx:150`). Every
  server request calls `supabase.auth.getUser()` (`lib/auth.ts:18`). **Internet down means
  nobody can sign in or load a page**, even though the documents are on the LAN.
- Supabase free plan, per third-party summaries (verify on Supabase's own pricing page):
  projects **pause after 7 days without activity** until someone restores them from the
  dashboard; **no automatic backups**; 500 MB database cap ([JetAdmin][s1], [Automation Atlas][s2],
  [Costbench][s3]). An office closure over the holidays could take the system offline.
- **Coupling that dictates the plan:** the app reads `auth.users` through Prisma
  (`lib/server/auth/lookups.ts:65`) and deletes from `auth.sessions` / `auth.refresh_tokens`
  (`lib/server/users/provider.ts:156-157`). Moving the database alone would break both. **The
  database and the auth provider have to move together.**

### 🔴 R2. No off-device backup exists, and none is scheduled
The backup command exists (`scripts/repository.mjs:483`), but it has never run on a schedule.
The only dumps are database-only pre-migration snapshots on the same disk as the live
data. Auth identities are in none of them. A disk failure on the server PC today would lose the documents.

### 🔴 R3. Account e-mail does not reach real users
Invites and password resets go through Resend in **testing mode**, which only delivers to the
Resend account owner (CLAUDE.md §4, recorded 2026-08-07; *not re-checked against the auth logs
today*). The UI deliberately hides that failure, so a GM who forgets a password has no working self-service path.

### 🟡 R4. A brief storage outage permanently marks files "unavailable"
The delivery route's catch-all turns **any** error into `state = MISSING`
(`app/documents/[id]/versions/[versionId]/route.ts:98-108`). That includes an unmounted drive, a
permissions change or too many open files. Getting files back is awkward:
`reconcile --recover` takes one version at a time and refuses any version that is not the
current one (`scripts/repository.mjs`, the `--recover` branch). Nothing re-verifies `MISSING`
files and puts them back to `READY`. With an external drive this is a realistic failure.

### 🟡 R5. Setup documentation disagrees with the code
- `.env.example:4` and `docs/internal-repository-deployment.md:57` tell the operator to set
  **`NEXT_PUBLIC_APP_URL`**. The code reads **`NEXT_PUBLIC_SITE_URL`**
  (`lib/server/auth/lookups.ts:264`, `lib/server/users/lookups.ts:38`). Following the guide on a
  new PC breaks every invite and recovery link.
- The guide describes `Contracts|Plans|…` folders. The code uses `PDF|WORD|EXCEL|IMAGES`.

### 🟡 R6. Windows deployment is untested, and the client most likely runs Windows (*assumption*)
- `scripts/extract-document.py:2` imports `resource`, which does not exist on Windows. Automatic
  descriptions will always fail there. They fail safely (manual descriptions still work) but silently.
- The permission check is skipped on Windows (`storage.ts:55`), so NTFS ACLs must be set by hand.
- Finalising uses hard links, which need **NTFS**. A typical exFAT/FAT32 external drive fails.
- The `realpath(parent) !== parent` check (`storage.ts:95`) has not been tested against Windows
  drive-letter casing or mapped drives.

### 🟡 R7. Production hosting does not exist yet
There is no auto-start service and no HTTPS: today's LAN URL is plain HTTP, so session cookies
travel in clear text over office Wi-Fi. There is also no firewall rule and no sleep/UPS policy.
`next start` binds to `0.0.0.0` by default (`node_modules/next/dist/docs/01-app/03-api-reference/06-cli/next.md:123`),
so without `-H 127.0.0.1` port 3000 is reachable on the LAN over HTTP, bypassing any HTTPS proxy.

### 🟡 R8. Historical attachments depend on Supabase Storage
The copy tooling exists (`repository import` / `copy`) but has not been run. If the Supabase
project is paused or lost, those 8 files go with it.

### 🟡 R9. One file per upload
The file input has no `multiple` (`app/(app)/documents/_components/upload-fields.tsx:112`), and the
server accepts one file per request. The requirement asks for one or many.

### 🟡 R10. The scanner needs the Internet every 3 days
`--fail-if-cvd-older-than=3` (`runtime.mjs:25`) blocks all uploads after 3 days without signature
updates. That is safe by design, but it is the one remaining online need once Stage 2 is done.
Separately, `clamscan` reloads its whole signature database on every scan (seconds of CPU and
roughly 1 GB RAM per upload; *typical ClamAV behaviour, not measured here*).

### 🟢 R11. The new-document path does not write a pending row first
`uploadByTitle` creates the `READY` row and links the final file inside one transaction
(`title-upload.ts:51-59`). If the commit fails after the link, an unreferenced file is left
behind. It is harmless and `reconcile` reports it. The deployment guide's "pending rows
precede filesystem writes" is only true for replacements.

### 🟢 R12. PDF previews generate audit noise
Each byte-range request re-reads and re-hashes the whole file and writes another audit row (`route.ts:79`).

### 🟢 R13. Backups are full copies with no pruning
Each run copies everything and deletes nothing, writes must be stopped, and `pg_dump` must match the server's major version.

**What is already right (keep it):** files stay outside the checkout; no static file URL exists;
storage keys come only from server UUIDs; traversal and symlink checks; `O_EXCL` and atomic
no-overwrite finalisation; content-type sniffing; mandatory scanning; SHA-256 checked on every
read; immutable versions; soft delete; full audit trail.

---

## 4. Architecture comparison

| | **A. Local backend, one computer** | **B. LAN server PC** | **C. Desktop app (Electron/Tauri)** | **D. Hybrid: local backend + files, cloud Auth/DB** |
|---|---|---|---|---|
| Matches this code | Yes, no change; it is B with one user | **Yes; this is what the code was built for** | Poorly. Server Actions need an embedded Node server | **Yes; this is today's state** |
| GM and Admin share documents | Only if exposed on the LAN, which makes it B | **Yes, one repository** | **No.** Each install has its own disk unless one becomes a server (back to B) | Yes |
| Works with Internet down | Files only; sign-in fails | Stage 1: no. **Stage 2: yes** | Yes (single user) | **No** |
| Recurring cost | $0 | **$0** | $0 software; Windows code-signing certificates are a recurring cost to avoid SmartScreen warnings | $0 within free tiers, with pause and limits risk |
| Security | Server is someone's daily workstation; that user can reach the folder | **Folder readable only by a service account; HTTPS; LAN only** | Files sit in every user's profile; harder to audit | Like B, plus a third party holds identities |
| Maintenance | Low, but disrupted by the user's reboots and updates | **One machine to patch, back up and keep on** | Packaging, auto-update and signing per release; two copies to back up | Like B, plus cloud dashboard settings |
| Change to codebase | None | Stage 1 small; Stage 2 moderate (auth) | Large (packaging, IPC, updates) | None |

Ways to make Auth and the database local (needed for Stage 2):

| Option | Verdict |
|---|---|
| Stay on Supabase free tier | $0 and no work, but fails the "no mandatory cloud" requirement and carries the pause and no-backup risks in R1 |
| Self-host Supabase (Docker) | Keeps the code, but runs about ten containers; Docker on Windows needs WSL2, and Docker Desktop's licence terms should be checked for a government body. Too heavy for a two-user office |
| **Local PostgreSQL + in-app session auth** | **Recommended.** PostgreSQL is free and runs as a Windows service; Prisma and every migration stay (no Supabase-specific roles found in `prisma/migrations/`). Password hashing with Node's built-in `crypto.scrypt`; sessions in a database table. **No new npm dependency.** The change is concentrated where auth already lives |
| Auth library (Better Auth / Auth.js) | Less custom code, but adds a dependency and its own tables; Next 16 compatibility must be verified. A reasonable alternative if you would rather not own session code |

---

## 5. Recommended architecture

**One designated, always-on office PC acts as the LAN server and runs everything.** The GM's
and Admin's PCs use an ordinary browser. Nothing is installed on them except a trusted HTTPS
certificate.

Why this beats the others:

- **It is the architecture the code already implements.** Option B needs no storage rewrite,
  and both users keep working from a single shared repository.
- **Stage 2 removes every mandatory cloud service** while keeping the UI, data model,
  migrations, storage and audit trail. Option D alone cannot meet the client's requirement,
  and Option C breaks sharing.
- **All software is free and open source:** Node.js, PostgreSQL, ClamAV, Caddy (HTTPS
  reverse proxy with a built-in local certificate authority), and WinSW/NSSM or
  systemd for the service. The remaining costs are one-time hardware (UPS, two external backup
  drives), electricity and someone's time.

**Delivery in two stages**

| Stage | Result | Still cloud |
|---|---|---|
| **1. Deploy and harden** | Server PC live on the LAN over HTTPS; files local; nightly verified backups; R4–R9 fixed; historical files copied local | Supabase Auth + DB (free tier) |
| **2. Remove cloud** | PostgreSQL and sign-in on the server PC; admin-issued setup codes replace e-mail; Supabase and Resend retired | Nothing mandatory. Internet only for ClamAV and OS updates |

**Suggested server PC** (*assumption until the client confirms hardware*): Windows 10/11 Pro
(for BitLocker) or Linux; 64-bit; **≥ 8 GB RAM** (ClamAV); SSD; NTFS data volume with
≥ 100 GB free; wired Ethernet; UPS. It should not be anyone's daily workstation.

---

## 6. Proposed system architecture

```
  GM PC (browser)        Admin PC (browser)
        │  HTTPS :443 (office LAN / Wi-Fi only)  │
        └──────────────────┬─────────────────────┘
                           ▼
  ┌──────────────────── Office server PC ────────────────────────────────┐
  │  Caddy (TLS, local CA, 25 MB body limit) ── binds LAN IP :443        │
  │        │ http://127.0.0.1:3000                                       │
  │        ▼                                                             │
  │  Next.js app (service, single process)                               │
  │   ├─ pages + Server Actions (auth, RBAC, audit)                      │
  │   ├─ /documents/:id/versions/:v  (authorised, checksum-verified)     │
  │   ├──► PostgreSQL 127.0.0.1:5432   ◄── Stage 2 (Stage 1: Supabase)   │
  │   ├──► D:\TWD-Repository\Uploads   (ACL: service account only)       │
  │   └──► ClamAV clamscan             (freshclam updates via Internet)  │
  │  Task Scheduler 02:00 → stop app → backup → verify → start app       │
  └──────────────────────────────┬───────────────────────────────────────┘
                                 ▼
          External drive A (nightly)  ⇄  Drive B (rotated off-site weekly)
```

```mermaid
flowchart LR
  subgraph Clients[Office LAN]
    GM[GM browser]
    AD[Admin browser]
  end
  GM -- HTTPS --> CADDY
  AD -- HTTPS --> CADDY
  subgraph Server[Office server PC]
    CADDY[Caddy reverse proxy<br/>local CA, LAN-only] --> APP[Next.js service<br/>127.0.0.1:3000]
    APP --> PG[(PostgreSQL<br/>localhost only)]
    APP --> FS[[Private document volume<br/>Uploads/Projects/...]]
    APP --> AV[ClamAV]
    JOB[Nightly backup job] --> PG
    JOB --> FS
  end
  JOB --> BK[(Encrypted external drives<br/>A nightly · B off-site)]
  AV -. signature updates .-> NET((Internet))
```

---

## 7. File storage workflows

**Project creation.** ADMIN fills in the project form. Alternatively, ADMIN or GM uploads with a
project title that matches no existing project, and the project is created automatically
(intentional per `docs/title-upload-redesign-2026-10-11.md:22`). PostgreSQL issues a UUID. The
row and a `PROJECT_CREATED` audit entry commit together. **No folder is created up front:** the
`Projects/<uuid>/…` folders appear on the first upload. That is deliberate, since empty
folders carry no information and nothing ever needs renaming.

```mermaid
sequenceDiagram
  actor U as Admin or GM
  participant A as Next.js (server PC)
  participant DB as PostgreSQL
  participant FS as Document volume
  participant AV as ClamAV
  U->>A: Upload (project title, document title, file)
  A->>A: Session + role check, size ≤ 20 MiB, magic-byte type, name sanitised, SHA-256
  A->>FS: Write Staging/<uuid>.part (O_EXCL, 0600, fsync, free-space check)
  A->>AV: Scan staged file
  AV-->>A: Clean (else: reject, staged bytes discarded)
  A->>FS: Re-read and verify hash
  A->>DB: BEGIN; lock title; find/create project; insert Document + Version
  A->>FS: link() to Projects/<p>/<type>/<doc>/<ver>.<ext> (refuses overwrite)
  A->>DB: currentVersion; audit DOCUMENT_UPLOADED; COMMIT
  A-->>U: "Document saved" only after commit
```

**Retrieval**

```mermaid
sequenceDiagram
  actor U as Admin or GM
  participant A as Next.js
  participant DB as PostgreSQL
  participant FS as Document volume
  U->>A: GET /documents/<doc>/versions/<ver>
  A->>A: Session + active TWD Admin/GM
  A->>DB: Version READY, project not trashed?
  DB-->>A: storageKey, size, sha256 (never sent to browser)
  A->>FS: open O_NOFOLLOW, verify size and SHA-256
  A->>DB: audit DOCUMENT_PREVIEWED / DOWNLOADED
  A-->>U: PDF/image inline (sandbox CSP) · DOCX/XLSX download
```

**Deletion and recovery.** ADMIN only. The project row is locked, `documents.deletedAt` and
`deletedById` are set, and `DOCUMENT_DELETED` is audited, all in one transaction. **The file is
untouched.** Restore clears `deletedAt` and writes `DOCUMENT_RESTORED`. Evidence pinned to
historical reports stays downloadable. Permanent deletion stays an operator-only task, done
deliberately from a backup-verified state. It is never a button.

**Backup and recovery.** See §11.

---

## 8. Database and storage design

**Metadata: the requested fields already exist.** No new document columns are needed.

| Requested | Existing column (`document_versions` unless noted) |
|---|---|
| Document ID | `documents.id`; per version `document_versions.id` |
| Project ID | `documents.projectId` |
| Original file name | `filename` (sanitised display name) |
| Stored file name | Last segment of `storageKey` (`<version UUID>.<ext>`) |
| Storage key | `storageKey` (unique, relative, validated) |
| File size | `fileSize` (bytes) |
| MIME type | `mimeType`, **detected from content**, not the browser's claim |
| Checksum | `sha256` |
| Uploaded by / at | `uploadedById` / `uploadedAt` |
| Status | `state`: PENDING · READY · QUARANTINED · MISSING · FAILED, plus `documents.deletedAt` for trash |
| Also present | `versionNo`, `replacementNote`, `operationId` (idempotency), `backend` (LOCAL/SUPABASE), description fields |

**Stage 2 additions (auth only):** `users.passwordHash`, `users.passwordChangedAt`;
`user_sessions` (id, userId, **hash** of the token, createdAt, lastSeenAt, expiresAt,
ip, userAgent); `account_codes` (one-time setup or reset code **hash**, purpose, expiresAt,
usedAt, issuedById). User IDs stay the same, so every foreign key and audit row stays valid.

**File binaries do not belong in PostgreSQL** here. Database dumps would balloon. Every
delivery would load 20 MiB through the connection pool. The current per-version checksum and
immutable-key design already gives integrity without that cost.

**Directory layout.** The data must live **outside** the application folder. The code refuses
to start uploads otherwise (`storage.ts:51`), so an app update or reinstall can never touch the
documents.

```
C:\TWD-App\                          application releases (replaceable on update)
  config\server.env                  secrets; ACL: service account + Administrators
D:\TWD-Repository\                   NTFS data volume, BitLocker on
  Uploads\                           = DOCUMENT_STORAGE_ROOT
    Projects\<project UUID>\<PDF|WORD|EXCEL|IMAGES>\<document UUID>\<version UUID>.<ext>
    Staging\<version UUID>.part
    Processing\                      description scratch, auto-reaped
  Scanner\database\                  ClamAV signatures
  Logs\
  PostgreSQL\data\                   Stage 2 (moved off C: for capacity)
E:\  (external, BitLocker To Go)     = DOCUMENT_BACKUP_ROOT, rotated with a second drive
```

Do **not** share `D:\TWD-Repository` as a network share. Browsers must go through the app. A
mapped drive would bypass authorization, audit and checksums.

---

## 9. Deployment strategy

- **Where it runs:** one designated office PC, ideally not someone's daily workstation. It is
  not a desktop app and not exposed to the Internet.
- **Network:** a DHCP reservation or static IP (e.g. `192.168.1.20`). A name such as
  `twd-docs`, set in the router's local DNS or in the two client PCs' `hosts` file.
- **Binding:**
  - Caddy listens on the LAN address at `:443` with `tls internal`. Install Caddy's root
    certificate once on each client PC so browsers trust it.
  - Next runs `next start -H 127.0.0.1 -p 3000`.
  - PostgreSQL uses `listen_addresses = 'localhost'`.
  - Set `NEXT_PUBLIC_SITE_URL=https://twd-docs`.
- **Firewall** (Windows Defender, Private profile): allow inbound 443 only from the office subnet
  or the two client IPs. Block 3000 and 5432 inbound.
- **Power:**
  - Sleep and hibernate off.
  - The service starts at boot under a dedicated local account.
  - BIOS "power on after AC loss" enabled.
  - UPS with automatic shutdown.
  - Windows Update active hours set outside office hours.
- **One process only.** The upload limit and the description lease are per process
  (`actions.ts:25`). Never run two instances against the same folder.

**When things fail**

| Event | Effect | Mitigation |
|---|---|---|
| Server PC off or crashed | Nobody can use the system. No copies live on client PCs | UPS, auto-start, a written "restore onto a spare PC from backup" procedure |
| Office Internet down | Stage 1: **no sign-in at all**. Stage 2: everything works; ClamAV keeps scanning for up to 3 days | Stage 2 |
| Client PC disconnects mid-upload | No partial file is ever published. A retry with the same `operationId` is recognised | Already handled |
| Disk nearly full | Uploads refused before writing; downloads keep working (`storage.ts:149-157`) | Raise `DOCUMENT_MIN_FREE_MIB` from 512 to **10240** and add a free-space alert |
| Storage volume missing | Today: files wrongly flagged MISSING (R4) | Fix R4 |

**Windows specifics:**
- ClamAV for Windows (`clamscan.exe`, `freshclam.exe` as a scheduled task)
- Node.js 22 LTS
- PostgreSQL Windows installer (Stage 2)
- NTFS-only data and backup drives
- Restrict NTFS ACLs with `icacls`
- Automatic descriptions disabled until R6 is fixed

---

## 10. Implementation roadmap

Each step lists **what changes · files · why · how · test · risk**. Steps marked *(ops)* change no code.

### Stage 0: decisions *(ops)*
Confirm with TWD:
- server PC hardware and OS
- client OS
- whether "no mandatory cloud" applies to sign-in and the database (i.e. whether Stage 2 is required)
- whether e-mailed invites and resets are still wanted
- backup drives and the off-site location
- recovery targets (suggested: lose at most 1 day of work, back within 1 business day)

### Stage 1: harden and deploy
1. **Fix the config drift (R5)**
   - What: use `NEXT_PUBLIC_SITE_URL` everywhere and correct the folder layout in the guide.
   - Files: `.env.example`, `docs/internal-repository-deployment.md`, `docs/local-upload-setup-2026-10-11.md`.
   - Why: a fresh install following the guide breaks invites and resets today.
   - Test: a unit test asserting every `process.env.X` read in `lib/` and `app/` appears in `.env.example`.
   - Risk: none.
2. **Make storage outages recoverable (R4)**
   - What: the delivery route marks `MISSING` only for "file absent" or "size/hash mismatch". "Storage root unavailable" and other I/O errors return 503 without changing state. `reconcile --apply` gains a re-verify path: `MISSING` + verified bytes → `READY` for **any** version, without touching `currentVersionNo` for older ones.
   - Files: `app/documents/[id]/versions/[versionId]/route.ts`, `lib/server/documents/storage.ts` (typed errors), `scripts/repository.mjs`, tests.
   - Test: rename the root → 503, state unchanged. Flip one byte → `MISSING`. Restore the byte → reconcile → `READY`.
   - Risk: masking real corruption. Mitigated because a hash mismatch still marks `MISSING`.
3. **Windows readiness (R6)** *(only if the server runs Windows)*
   - What: guard the `resource` import and enforce timeouts only on Windows, or set a flag disabling auto-descriptions. `storage:check` verifies NTFS, hard-link support and an ACL listing.
   - Files: `scripts/extract-document.py`, `scripts/storage-check.mjs`, possibly `storage.ts:95`.
   - Test: the full test suite plus `storage:check` **on the real server PC**.
   - Risk: Windows path quirks. Mitigated by testing on the target before cutover.
4. **Multi-file upload (R9)**
   - What: `<input multiple>` and a drop zone feeding a client-side queue. Files are sent **one at a time** through the unchanged `uploadDocument`, each with its own `operationId`, with per-file status and retry.
   - Files: `app/(app)/documents/_components/upload-fields.tsx`, a new `upload-queue.tsx`.
   - Why one at a time: it avoids the 2-upload cap and needs no server change.
   - Test: 10 files including one disguised `.exe` and one 21 MiB file → 8 saved, 2 clear errors. A retry does not duplicate.
   - Risk: low.
5. **Production service + HTTPS (R7)**
   - What: `next build`; a service via WinSW/NSSM (Windows) or systemd (Linux) running `next start -H 127.0.0.1`; a Caddyfile (`tls internal`, `request_body max_size 25MB`, ≥ 120 s timeouts).
   - Files: new `deploy/` (Caddyfile, service definition, README); `next.config.ts` unchanged unless `output: "standalone"` is chosen (documented in `node_modules/next/dist/docs/01-app/02-guides/building.md`).
   - Server Actions compare `Origin` with `Host`; Caddy preserves `Host`, so `allowedOrigins` should not be needed (verify).
   - Test: reboot the server → both clients reach `https://twd-docs` with no warning; a 20 MiB upload through Caddy works; port 3000 is unreachable from a client.
   - Risk: body-limit mismatch. Keep Caddy's limit above Next's (`next.config.ts`).
6. **Scheduled backups + verification (R2, R13)**
   - What: a script that stops the service, runs `npm run repository -- backup --apply --writes-stopped --actor <admin id>`, and restarts the service in a `finally` block, logging success or failure. New `repository verify <dir>` (re-hash a backup against its manifest) and `repository prune` (14 daily / 8 weekly / 12 monthly, explicit flag).
   - Files: `scripts/repository.mjs`, new `deploy/backup-job.ps1` (or `.sh`), Task Scheduler or systemd timer.
   - Test: a restore drill into an empty database and folder; counts and hashes match; sample documents open.
   - Risk: the service is left stopped after a failure. The restart sits in `finally`, and a failure marker is written.
7. **Copy historical attachments local (R8)** *(ops, tooling exists)*
   - What: `repository inventory → import → copy → reconcile` with writes stopped, per the guide.
   - Test: all 8 become `READY` + `LOCAL`; old `/attachments/<id>` links now resolve to the local route (`lib/server/attachments/queries.ts` already handles this).
   - Risk: low. Cloud originals are kept.
8. **Move the existing local files from this Mac** *(ops)*
   - What: with the app stopped, copy the `Uploads` tree with relative keys preserved (`robocopy /E /COPY:DAT /DCOPY:T` or `rsync -a`), set `DOCUMENT_STORAGE_ROOT` on the server, run `repository reconcile` read-only and expect every version available.
   - Rollback: the source tree is left untouched.
9. **Health checks** *(small)*
   - What: a daily read-only reconcile plus a check of free space, last-backup age, scanner signature age, and `MISSING`/`QUARANTINED` counts, written to a log and optionally shown on an Admin-only panel.

### Stage 2: remove the cloud *(needs your approval; the largest change)*
10. **Local PostgreSQL** *(ops)*
    - What: install PostgreSQL at a major version ≥ Supabase's so the dump restores; localhost only; strong password.
    - Test: restore a fresh dump into it on an isolated copy, run `prisma migrate deploy`, run the integration tests against it.
11. **Local auth schema**
    - What: a new migration for the tables in §8.
    - Files: `prisma/schema.prisma`, `prisma/migrations/<new>`.
12. **Replace Supabase Auth**
    - Files: `lib/auth.ts` (session by cookie), `lib/supabase/proxy.ts` → a session-checking proxy, `app/login/page.tsx` (server-side sign-in action), `app/set-password` and `app/reset-password` (code-based), `lib/server/auth/*`, `lib/server/users/provider.ts` (the existing `ProvisioningProvider` seam: create user + setup code; deactivate = delete sessions), `lib/server/account/queries.ts` (e-mail from `users`, which also ends the §4 e-mail drift), then remove `lib/supabase/*` and `@supabase/*`.
    - Design:
      - Passwords: `crypto.scrypt` with a per-user salt, compared with `timingSafeEqual`.
      - Sessions: a 32-byte random token. The cookie is `HttpOnly; Secure; SameSite=Lax`. Only the token's SHA-256 is stored. Rotated at sign-in. Idle and absolute expiry.
      - Login: per-account and per-IP throttling.
      - Invites and resets: the Admin or GM issues a single-use code shown once on screen and hands it over in person, expiring after 24 h. All of it audited.
    - Test:
      - Port the existing auth tests.
      - Add session fixation, expiry, deactivation-kills-sessions, brute-force throttle, code reuse and expiry.
      - Rerun the secret-containment test.
    - Risk: security-critical code. Mitigated by keeping the existing choke points (`getCurrentUser`, the proxy, `ProvisioningProvider`), a dedicated security review, and rehearsal on an isolated copy.
13. **Cut-over**
    - What: stop the app; `pg_dump` the public schema from Supabase; restore locally; migrate; compare row counts and field checksums (the preservation-check method already used on 2026-10-11).
    - Every user receives a setup code, because Supabase's password hashes are deliberately not carried over: that would need a bcrypt dependency for at most six accounts.
    - Rollback: Supabase stays untouched and read-only for 30 days; reverting is the previous release plus the old environment file.
14. **Retire Supabase and Resend** after 30 stable days, ≥ 2 verified backups and step 7 complete. Export a final Supabase archive to the backup drive first. Remove the `SUPABASE` redirect branch in `lib/server/documents/queries.ts:177` but keep the enum value.

---

## 11. Security and backup strategy

| Threat | Control in place (verified) | Add |
|---|---|---|
| Unauthorised file access | No static route; every read via an authenticated route plus active TWD Admin/GM; storage key never sent to the browser (`queries.ts:154`) | NTFS ACL for the service account only; no SMB share; BitLocker |
| Directory traversal | Keys built from server UUIDs; segment regex; per-parent `lstat`/`realpath`; `O_NOFOLLOW` (`storage.ts:27-100`) | — |
| Unsafe filenames | Sanitised; never part of a path; RFC 5987 `Content-Disposition` | — |
| Malicious uploads | Magic-byte detection; allowlist (PDF, JPEG, PNG, WebP, DOCX, XLSX); legacy DOC/XLS refused; mandatory ClamAV; inline only PDF and images under a `sandbox` CSP; `nosniff` | Keep signatures current; optionally `clamd` for speed |
| Overwriting | `O_EXCL` staging; `link()` refuses an existing target; UUID per version; versions immutable | — |
| Accidental deletion | Soft delete only (Admin); project trash; FK `RESTRICT`; triggers protect published evidence | Backups; no admin rights for daily users on the server |
| DB and file inconsistency | `operationId` idempotency; PENDING/QUARANTINED; `reconcile` reports unreferenced files | Fix R4; R11 is acceptable |
| Corruption | SHA-256 verified on every read and every backup copy | Weekly read-only reconcile (a scrub) |
| Disk exhaustion | Free-space reserve before writing; `ENOSPC` reported clearly | Reserve of 10 GiB; alert |
| Host failure | — | UPS; nightly backups; written restore procedure |
| Eavesdropping on Wi-Fi | — (HTTP today) | HTTPS via Caddy; bind the app to localhost |
| Accountability | Upload, replace, delete, restore, preview, download and description edits all audited | — |

**Backup plan (free software, existing tooling)**

- **What:**
  - the PostgreSQL dump (in Stage 2 this includes accounts)
  - every document version file
  - the configuration: environment file, Caddy CA key, ClamAV config, stored encrypted and separately
  - a manifest of sizes and SHA-256 hashes
- **When:** nightly at 02:00. The app stops for the few minutes of a consistent copy, then restarts automatically.
- **Where:** drive A connected nightly, drive B swapped weekly and kept off-site (another TWD office or a safe). Both are encrypted (BitLocker To Go). Optionally also a second office PC.
- **Retention:** 14 daily, 8 weekly, 12 monthly (needs the `prune` command from step 6).
- **Verification:** every copy is re-hashed as it is written (existing behaviour); a weekly `verify` of the newest set; a **quarterly restore drill** into an isolated database and folder, comparing counts and hashes and opening sample files.
- **Restore a single file:** copy that version's bytes from the newest verified backup to the same relative key, then `reconcile` (after the R4 fix it returns to `READY`). Never edit a checksum to match a file.
- **Restore a whole server:**
  1. Install the same software on a spare PC.
  2. Restore the database dump into it.
  3. Copy the manifest's file set, keeping relative keys.
  4. Set the environment.
  5. `storage:check`, then `reconcile`.
  6. Smoke-test.
  7. Point the `twd-docs` name at the new PC.

---

## 12. Testing and acceptance criteria

| Test | Expected result |
|---|---|
| Single upload (each allowed type) | Saved; correct project; key under `Projects/<project UUID>/…`; audit row; checksum matches |
| Bulk upload, 10 files with 2 bad | 8 saved, 2 named errors; no partial files; retry does not duplicate |
| Preview and download | PDF and images inline in a sandbox; DOCX/XLSX download with the original name; PDF byte ranges work |
| Project organisation | A document appears only under its project; same title in two projects stays separate |
| GM and Admin upload at the same time | Both succeed (or a clear "busy, retry"); no cross-contamination |
| Unauthorised access | No session → `/login`; deactivated → signed out within one request; retired role → denied; trashed document URL → 404; port 3000 and the storage folder unreachable from a client |
| Duplicate filenames | Two `report.pdf` uploads become independent documents; nothing overwritten |
| Large files | 20 MiB accepted through Caddy; 20 MiB + 1 byte refused with the size message |
| DB/file consistency | Kill the app between scan and commit → nothing published; reconcile reports it; recovery works |
| Restart the app | Documents and sessions intact |
| Reboot the server PC | Service, HTTPS and the scheduled backup all come back with no manual step |
| Network interruption | Client unplugged mid-upload → nothing published, retry is clean. Stage 2: Internet unplugged → everything works |
| Insufficient disk | Below the reserve → upload refused before writing; downloads unaffected |
| Storage volume missing (after the R4 fix) | 503 "temporarily unavailable"; states unchanged; back to normal when the volume returns |
| Backup and restore | Nightly manifest present; quarterly drill restores matching counts and hashes |
| Delete and recover | Admin trash hides the document, keeps the file and is audited; restore brings it back; GM cannot trash |

**Acceptance:**
- Every row above passes on the **real server PC with both real client PCs**.
- No client PC needs filesystem access to the repository.
- Two consecutive verified nightly backups and one successful restore drill.
- `npm test`, lint, `tsc` and the production build pass.
- For Stage 2: the system works with the Internet unplugged, and no `@supabase` package remains.

---

## Assumptions and unknowns

- **Client OS:** unknown. Windows assumed from the brief.
- **Server PC hardware:** unknown.
- **Expected document volume:** unknown. 20 MiB per file maximum; a few thousand files fit easily on a 100 GB volume.
- **Number of users:** two active roles (GM and Admin). The database holds 6 user rows, most retired (per the 2026-10-11 report).
- **Not re-verified today:** the Resend testing-mode status (recorded 2026-08-07) and the count of 8 historical attachments (recorded 2026-10-11).
- **Supabase free-tier terms:** from third-party summaries; confirm on supabase.com/pricing.

[s1]: https://www.jetadmin.io/blog/supabase-pricing-2026-guide-to-plans-limits-and-real-world-costs/
[s2]: https://automationatlas.io/answers/supabase-free-tier-limits-2026/
[s3]: https://costbench.com/software/database-as-service/supabase/free-plan/
