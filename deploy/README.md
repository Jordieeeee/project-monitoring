# Backend PC runbook

How to install the TWD document system on the office server PC and keep it running.
The architecture and the reasons behind it are in
[`docs/local-storage-architecture-review-2026-10-19.md`](../docs/local-storage-architecture-review-2026-10-19.md).
Historical-file import and restore procedures are in
[`docs/internal-repository-deployment.md`](../docs/internal-repository-deployment.md). Moving the
database and sign-in off Supabase is section 10.

Everything here is free software. Commands are for **Windows 10/11 Pro**; Linux equivalents follow
each Windows step. Replace these example values everywhere:

| Example | Meaning |
|---|---|
| `twd-docs` | The name people type in the browser |
| `192.168.1.20` | The server PC's reserved LAN address |
| `192.168.1.0/24` | The office network |
| `twdsvc` | Dedicated local account the services run as. Not a person's account |
| `C:\TWD-App\current` | Application release (replaced on every update) |
| `D:\TWD-Repository` | Data volume. **NTFS**, BitLocker on, not the system drive if a second disk exists |
| `E:\` | External backup drive (NTFS, BitLocker To Go). A second drive rotates off-site weekly |

> **Templates checked by reading only.** `Caddyfile`, the WinSW XML, the PowerShell scripts (the installer
> included) and the systemd units were written for this runbook and could not be run on the development
> Mac. Validate them on the server: `caddy validate --config Caddyfile`, `systemd-analyze verify
> deploy/linux/*.service`, `deploy\windows\verify.ps1`, and a manual run of each scheduled task.

## Quick install on Windows (recommended)

`deploy\windows\install.ps1` does sections 1–8 below in one run. Sections 1–8 stay as the reference for
what it does and for a Linux or hand-made install. After it, daily use is: turn the PC on, open the
bookmark. Nobody has to sign in to Windows, open a terminal or keep a window open, and `start.bat`
(the test package) is never used.

**Do by hand first** (a script cannot):

1. Install Node.js 22 LTS, PostgreSQL 17 (EDB installer; write down the `postgres` password), and ClamAV
   (Windows x64 .msi). Keep their default folders.
2. Put the code in `C:\TWD-App\current` (`git clone`, or copy a release folder). No spaces in the path,
   not under `C:\Users`.
3. Download `caddy.exe` (Windows amd64, caddyserver.com) and `WinSW-x64.exe` (2.x, github.com/winsw/winsw)
   into `C:\TWD-App\tools`.
4. Reserve the PC's address on the router (DHCP reservation). Turn on "restore on AC power loss" in the
   BIOS. Connect the UPS. Plug in the backup drive. If the Windows test package is on this PC, run its
   `cleanup.bat`.

**Run it:** open PowerShell with *Run as administrator*, then

```powershell
cd C:\TWD-App\current
powershell -ExecutionPolicy Bypass -File deploy\windows\install.ps1
```

It asks for the server name (default `twd-docs`), the address, the data and backup folders, and the
`postgres` password, shows a summary and waits for a Y. Then it:

- turns sleep off, creates the data folders and locks them (section 2), downloads virus signatures (3);
- limits PostgreSQL to this PC and creates the `twd` role and database with a generated password (4);
- writes `.env.local` (passwords are never shown), runs `npm ci` and `npm run build` (5), and lets users
  read but only administrators change `C:\TWD-App`;
- installs two services that start with Windows (6): **twd-app**, which waits for PostgreSQL and runs as
  the virtual account `NT SERVICE\twd-app` (no password to manage; it replaces the `twdsvc` account of
  sections 1–6), and **caddy** for HTTPS. Caddy logs to `<data>\Logs\caddy.log`;
- adds the firewall rules and, if Windows calls the network Public, offers to mark it Private (7);
- registers the signature-update and health-check tasks (8), and the nightly backup once
  `-BackupActorId` is given;
- makes `C:\TWD-App\client-setup`, runs it on this PC, and runs `storage:check`.

While the database is still empty, the app service is installed but **not started**. Then:

1. **Move the data** (section 10). Afterwards run the installer again with the backup's Admin:
   `install.ps1 -BackupActorId <user id of an active Admin>`. This also applies any pending database
   migrations and starts the app.
2. **Check:** `deploy\windows\verify.ps1` (as administrator). Restart the PC, wait two minutes at the
   sign-in screen, sign in and run it again. Every line should say PASS; WARN lines say what to look at.
3. **The GM's PC:** copy `C:\TWD-App\client-setup` to a USB stick, double-click `client-setup.bat`, and
   accept the administrator prompt. It trusts the certificate, adds the name to the hosts file, puts a
   *TWD Documents* shortcut on the desktop and checks the server answers. Save `https://twd-docs` as a
   bookmark.
4. Do the hand checks of **section 9** (sign-in, uploads, refusals, test restore).

**Updating the app later:** get the new code into `C:\TWD-App\current` (`git pull` as administrator),
then run `install.ps1` again. It stops the app, rebuilds, applies migrations and starts it, keeping the
existing passwords and settings. Each run keeps a log in `C:\TWD-App\services\install-<date>.log`.

**Running it again is safe.** It keeps `.env.local`'s database password and any lines it does not
manage (for example the cut-over values, or ClamAV daemon settings from section 3).

## 1. Prepare the PC

- **Install:**
  - Node.js 22 LTS
  - PostgreSQL 17 (the EDB installer for Windows; it also installs `pg_dump` and `pg_restore`)
  - ClamAV for Windows (`clamscan.exe`, `freshclam.exe`)
  - Caddy (a single `caddy.exe`)
  - WinSW 2.x
  - Git (or copy a release folder)
- **Linux:** install `nodejs`, `postgresql-17`, `clamav` with `clamav-freshclam`, and `caddy` from the distribution's packages.
- **Power:**
  - Run `powercfg /change standby-timeout-ac 0` and `powercfg /change hibernate-timeout-ac 0`.
  - Enable "restore on AC power loss" in the BIOS.
  - Connect the UPS and its shutdown software.
  - Set Windows Update active hours outside office hours.
- **Account:** create the local account `twdsvc` with a long random password and no interactive use. It needs "Log on as a service", which services.msc grants when the account is chosen there.

## 2. Folders and permissions

```powershell
mkdir D:\TWD-Repository\Uploads, D:\TWD-Repository\Scanner\database, D:\TWD-Repository\Logs
# Private to SYSTEM, Administrators and the service account. Inherited "Users" and
# "Authenticated Users" entries from D:\ are removed. storage:check fails until this is done.
icacls D:\TWD-Repository /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" "$env:COMPUTERNAME\twdsvc:(OI)(CI)M"
```

Linux: `install -d -m 700 -o twdsvc -g twdsvc /srv/twd-repository/Uploads /srv/twd-repository/Scanner`.

**Never share `D:\TWD-Repository` on the network.** Browsers reach files only through the application.
A mapped drive would bypass sign-in, permissions, checksums and the audit trail.

## 3. Malware scanner

Create `D:\TWD-Repository\Scanner\freshclam.conf`:

```text
DatabaseDirectory D:\TWD-Repository\Scanner\database
DatabaseMirror database.clamav.net
```

Run `"C:\Program Files\ClamAV\freshclam.exe" --config-file="D:\TWD-Repository\Scanner\freshclam.conf"` once now.
Step 8 schedules it four times a day. **Uploads stop when signatures are more than 3 days old.**
Linux: the `clamav-freshclam` service keeps `/var/lib/clamav` current. Leave `DOCUMENT_SCANNER_DATABASE` unset there.

### Faster scanning with the ClamAV daemon (optional, recommended)

`clamscan.exe` loads every signature again for each file: measured on the development Mac at
**about 10 seconds and 800 MB of memory per upload**, which is most of what a person waits for. The ClamAV daemon
(`clamd`) loads them once and scans a file in **well under a tenth of a second**. The cost is
that `clamd` keeps roughly 1 GB of memory in use all the time — decide with that in mind on a
PC somebody also works on.

1. Create `D:\TWD-Repository\Scanner\clamd.conf` (the last seven lines are the upload policy
   `clamscan` is otherwise given by the app; `npm run storage:check` refuses a daemon without
   them):

   ```text
   TCPSocket 3310
   TCPAddr 127.0.0.1
   DatabaseDirectory D:\TWD-Repository\Scanner\database
   FailIfCvdOlderThan 3
   AlertEncrypted yes
   AlertExceedsMax yes
   MaxFileSize 21M
   MaxScanSize 100M
   MaxRecursion 16
   StreamMaxLength 25M
   ```

2. Install and start it as a Windows service with ClamAV's own `clamd.exe --install-service`
   (see ClamAV's Windows documentation), then `net start clamd`. 🟡 **Not yet tried on a
   Windows PC:** ClamAV's Windows service reads `clamd.conf` from its install folder unless
   told otherwise, so check `clamdscan --config-file=… --ping 3` answers `PONG` before step 3.
   Keep the freshclam task from step 8, and add
   `NotifyClamd D:\TWD-Repository\Scanner\clamd.conf` to freshclam.conf so the daemon picks up
   new signatures.
3. In `.env.local`: `DOCUMENT_SCANNER_EXECUTABLE=C:/Program Files/ClamAV/clamdscan.exe`,
   `DOCUMENT_SCANNER_CONFIG=D:/TWD-Repository/Scanner/clamd.conf`, and **remove**
   `DOCUMENT_SCANNER_DATABASE` (the app refuses it with clamdscan, because clamd reads
   `DatabaseDirectory` instead).
4. Run `npm run storage:check`, then restart the app.

Files are **streamed** to the daemon, so `clamd` never needs access to the private uploads folder.
If the daemon stops, uploads are refused with "the scanner is unavailable" and nothing is
published — the same as a missing `clamscan.exe`. To go back, restore the three values above.

## 4. Database

PostgreSQL runs on this PC and is reachable from this PC only.

- **Install:** in the EDB installer, keep port 5432, set a long random password for `postgres` and store it
  with the District's other administrator passwords. Put the data directory on the data volume, outside
  `D:\TWD-Repository` (for example `D:\PostgreSQL\data`), so the installer can give its own service
  account access to it.
- **Local connections only.** In `postgresql.conf` set `listen_addresses = 'localhost'`. In `pg_hba.conf`
  keep only the `host` lines for `127.0.0.1/32` and `::1/128`, with method `scram-sha-256`. Restart the
  `postgresql-x64-17` service. Section 7's firewall rule blocks port 5432 as a second layer.
- **Create the application's role and database.** One role owns the database and is used by both the
  application and migrations. It is **not** a superuser:

  ```powershell
  & "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h 127.0.0.1 -c "CREATE ROLE twd LOGIN PASSWORD '<long random>'"
  & "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h 127.0.0.1 -c "CREATE DATABASE twd OWNER twd ENCODING 'UTF8' TEMPLATE template0"
  ```

  Linux: the same two statements through `sudo -u postgres psql`.
- **Leave the database empty.** Section 10 fills it from Supabase. Do not run `prisma migrate deploy`
  first: the move refuses a database that already has tables.

## 5. Application

```powershell
cd C:\TWD-App
git clone <repository> current   # or copy a release folder
cd current
npm ci
copy .env.example .env.local     # then fill in every value
npm run build
```

- **`.env.local` holds the secrets.** Restrict it:
  `icacls .env.local /inheritance:r /grant:r "*S-1-5-18:F" "*S-1-5-32-544:F" "$env:COMPUTERNAME\twdsvc:R"`.
- **Required values:**
  - `NEXT_PUBLIC_SITE_URL=https://twd-docs`
  - `DATABASE_URL` and `DIRECT_URL`, both `postgresql://twd:<password>@127.0.0.1:5432/twd`
  - `PG_DUMP_EXECUTABLE=C:/Program Files/PostgreSQL/17/bin/pg_dump.exe`
  - `PG_RESTORE_EXECUTABLE=C:/Program Files/PostgreSQL/17/bin/pg_restore.exe`
  - `DOCUMENT_STORAGE_ROOT=D:/TWD-Repository/Uploads`
  - `DOCUMENT_SCANNER_EXECUTABLE=C:/Program Files/ClamAV/clamscan.exe`
  - `DOCUMENT_SCANNER_DATABASE=D:/TWD-Repository/Scanner/database`
  - `DOCUMENT_BACKUP_ROOT=E:/TWD-Backups`
  - `DOCUMENT_MIN_FREE_MIB=10240`
- **Leave the four `DOCUMENT_PYTHON`/`PDFTOTEXT`/`PDFTOPPM`/`TESSERACT` values empty on Windows.**
  Automatic descriptions are disabled there, because the extraction tools cannot be resource-bounded.
  Manual descriptions work.

Then run `npm run storage:check -- --init` as `twdsvc`. It verifies:
- the private folder;
- hard-link support, which needs NTFS (exFAT/FAT32 fail);
- that the scanner accepts a clean PDF and rejects the EICAR test string and a password-protected ZIP.

## 6. Services

- **Application:** copy `deploy\windows\twd-app.xml` and `WinSW-x64.exe` (renamed `twd-app.exe`) into
  `C:\TWD-App\services`, adjust the paths, then run `twd-app.exe install` from an elevated prompt. In
  services.msc, set the service's "Log On" to `twdsvc`, then start it. Run one process only: upload
  limits are per process.
- **Caddy:** copy `deploy\Caddyfile` beside `caddy.exe`, edit the name and address, then run
  `sc.exe create caddy start= auto binPath= "C:\caddy\caddy.exe run --config C:\caddy\Caddyfile"` and
  `sc.exe start caddy`.
- **Linux:**
  - Copy `deploy/linux/*.service` and `*.timer` to `/etc/systemd/system/`.
  - Run `systemctl enable --now twd-app twd-descriptions caddy`.
  - Put the Caddyfile at `/etc/caddy/Caddyfile`.

## 7. Network

```powershell
New-NetFirewallRule -DisplayName "TWD HTTPS (office LAN)" -Direction Inbound -Protocol TCP -LocalPort 80,443 -RemoteAddress 192.168.1.0/24 -Profile Private -Action Allow
New-NetFirewallRule -DisplayName "TWD block direct app and database ports" -Direction Inbound -Protocol TCP -LocalPort 3000,5432 -Action Block
```

- **Never forward these ports from the Internet router.** The system is LAN-only.
- **Reserve the address:** add a DHCP reservation for the server.
- **Name lookup:** on each client PC, add `192.168.1.20  twd-docs` to `C:\Windows\System32\drivers\etc\hosts`, unless the router provides local DNS.

**Trust the certificate.** Caddy creates its own certificate authority on first start. Its root certificate is at:
- Windows: `C:\Windows\System32\config\systemprofile\AppData\Roaming\Caddy\pki\authorities\local\root.crt`, when running as a service
- Linux: `/var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt`

Copy it to each client PC and, in an elevated prompt there, run `certutil -addstore -f Root root.crt`. Then
`https://twd-docs` opens with no warning. **Never click through a certificate warning on this system:** a
warning means the PC is not talking to the server it trusts.

## 8. Scheduled tasks

From an elevated PowerShell prompt:
`deploy\windows\register-tasks.ps1 -ActorId <user id of an active TWD Admin>`. It registers three tasks:

| Task | When | What |
|---|---|---|
| TWD nightly backup | 02:00 | Stops the app, backs up the database and every file to `E:`, restarts the app, verifies the new set, prunes old ones (14 daily / 8 weekly / 12 monthly) |
| TWD malware signature update | 4× daily | `freshclam` |
| TWD health check | 07:30 | `repository health`: backup age, signature age, free space, missing or stuck files |

- **Logs:** `D:\TWD-Repository\Logs\backup.log` and `health.log`.
- **Failures:** a failed task shows a non-zero "Last Run Result" in Task Scheduler. **Someone must look at it weekly**, or after any power cut.
- **Linux:** set `TWD_BACKUP_ACTOR` in `twd-backup.service` and the backup drive's mount point in `RequiresMountsFor`, then run `systemctl enable --now twd-backup.timer twd-health.timer`. `systemctl --failed` lists problems.

**Rotate drives.** Swap the external backup drive for its twin every week and keep the other one away from the server (another office or a safe). A backup in the same room survives a disk failure but not a fire or theft.

## 9. Before people use it

`deploy\windows\verify.ps1` checks the parts a script can (services, ports, certificate, permissions,
signatures, tasks, sleep). Run these once on the real server with both client PCs:

1. Reboot the server. PostgreSQL, the application, Caddy and the scheduled tasks come back with nobody
   signed in.
2. From each client, `https://twd-docs` opens with no certificate warning. `http://192.168.1.20:3000` does **not** open.
3. Sign in from each client. Sign out, enter a wrong password once, then sign in again. Under Accounts,
   issue a reset code for a test account and use it from the other client.
4. Upload one of each type (PDF, DOCX, XLSX, JPEG) and a batch of several files. Preview and download each.
5. Try a 21 MiB file and a renamed `.exe`. Both are refused with a clear reason.
6. Run the backup task by hand. `backup.log` ends with "verified". Then restore that set into a scratch
   folder and database as described in `docs/internal-repository-deployment.md`, and open a restored file.
7. Unplug the backup drive and run the health task. It reports the drive as not connected. Plug it back in.
8. Rename `D:\TWD-Repository\Uploads\Projects` briefly and open a document. You see "temporarily
   unavailable", **not** "missing". Rename it back. The document opens again with no repair needed.

## 10. Moving onto this PC and off Supabase

Do this once, with the application stopped everywhere, in this order. Files move first because the
database move refuses to start while any record still points at Supabase Storage.

1. **New documents from the old backend PC:** copy its whole `Uploads` folder, keeping every relative
   path. Windows: `robocopy <old>\Uploads D:\TWD-Repository\Uploads /E /COPY:DAT /DCOPY:T`.
   Linux/macOS: `rsync -a <old>/Uploads/ /srv/twd-repository/Uploads/`.
2. **Historical attachments still in Supabase Storage.** For this step only, point `DATABASE_URL` at the
   Supabase database and uncomment the two Supabase lines at the end of `.env.local`. Run `inventory`,
   `import` and `copy` in that order, each first without and then with
   `--apply --writes-stopped --actor <Admin id>`, exactly as in `docs/internal-repository-deployment.md`.
   Cloud originals are never deleted.
3. **Check the files:** `npm run repository -- reconcile` (read-only). Every version must show
   `"available":true`.
4. **Move the database.** Set `SOURCE_DATABASE_URL` to the Supabase database's direct URL (port 5432,
   not the pooler) and `DIRECT_URL` to the new local database. Then:

   ```powershell
   npm run db:move-to-local
   ```

   This is read-only. It lists the row counts, the one migration still to apply, and each account whose
   sign-in address will be kept (the profile table and Supabase's sign-in table disagree on every
   seeded account; the address people actually sign in with wins). Any reason it cannot start is
   listed under `refusals`. When there are none:

   ```powershell
   npm run db:move-to-local -- --apply --writes-stopped --actor <Admin id>
   ```

   It copies the data, checks every table's row count against Supabase, applies local sign-in, records
   each kept address in the audit trail, and prints a **one-time reset code** for that administrator.
   It is shown once. Supabase is only read, never changed.
5. **Switch over:** set `DATABASE_URL` to the local database, comment the Supabase lines out again, and
   start the services. With the quick install, run `install.ps1 -BackupActorId <Admin id>` instead: it
   restores `DATABASE_URL`/`DIRECT_URL` to the local database, registers the backup and starts the app. Open `https://twd-docs/reset-password`, enter the code and choose a password.
6. **Everyone else:** nobody else has a password yet. Under **Accounts**, issue each person a reset code
   (or a setup code for anyone still invited) and hand it to them in person. Each code works once and
   expires after 24 hours (72 for a setup code).
7. **Run section 9** on the real server.
8. **Retire Supabase and Resend** only after section 9 passes and one nightly backup has verified.
   Until then, pointing `DATABASE_URL` back at Supabase is a working fallback (anything done on the
   new server in between would be lost, so decide within a day). Retiring means: delete the Supabase
   project (after taking one last `pg_dump` and a copy of Storage for the archive), delete the Resend
   API key and domain, and remove `SOURCE_DATABASE_URL` and the Supabase lines from `.env.local`.

## 11. Accounts and lost passwords

People get in with one-time codes, not e-mail. An administrator or the General Manager issues them under
**Accounts**: a **setup code** for someone invited, a **reset code** for someone who forgot their password.
A new code withdraws the previous one. The code is shown once; only a hash is stored.

If nobody who can issue codes can sign in (for instance, the only administrator forgot their password),
use the server's console:

```powershell
npm run accounts -- list
npm run accounts -- issue-code --email admin@tanauanwd.gov.ph --purpose reset --actor <Admin id>
npm run accounts -- issue-code --email admin@tanauanwd.gov.ph --purpose reset --actor <Admin id> --apply
```

The first two lines change nothing. The actor may be the locked-out administrator themself: whoever can
run this already controls the server. The audit trail records that the code came from the console.
