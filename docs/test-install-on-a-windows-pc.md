# Test install on a Windows PC

A practice run of the office-server setup on a borrowed Windows 10/11 PC (a friend's PC),
before doing it for real at TWD. It follows [`deploy/README.md`](../deploy/README.md) but
leaves out what a short test does not need: the BitLocker data drive, the `twdsvc` service
account, the scheduled backups and the Supabase move.

**Rules for this test**

- **Use made-up data only.** Never copy TWD's real database or files onto a personal PC.
  The database here starts empty.
- **Write down every error and what fixed it.** `deploy/windows/*` and `deploy/Caddyfile`
  have never been run on Windows. Anything that breaks here will also break at the office.
- You need **two computers**: the friend's PC (the "server") and your laptop (playing the
  GM's PC). Both must be on the same Wi-Fi or network.

Values used below (change them if you like, but the same way everywhere):

| Value | Meaning |
|---|---|
| `C:\TWD-App\current` | The application folder |
| `C:\TWD-Test` | Test data: uploads, scanner signatures, logs |
| `twd-docs` | The name typed in the browser |
| `192.168.1.50` | The friend's PC's IP address. **Find the real one in step 5.1** |

Open PowerShell with **"Run as administrator"** wherever a step says *(admin)*.

---

## Part 1: Install the software (friend's PC)

1. **Node.js 22 LTS**: download from nodejs.org and install with the defaults.
2. **PostgreSQL 17**: use the EDB Windows installer (postgresql.org → Download → Windows).
   - Keep port **5432**.
   - Choose a password for the `postgres` superuser and **write it down**.
   - Skip Stack Builder at the end.
3. **ClamAV for Windows**: download the `.msi` installer from clamav.net and install it to
   `C:\Program Files\ClamAV`.
4. **Caddy**: download `caddy_windows_amd64.exe` from caddyserver.com/download, rename it
   `caddy.exe` and put it in `C:\caddy\`.
5. Close and reopen PowerShell, then check the versions:

   ```powershell
   node -v
   & "C:\Program Files\PostgreSQL\17\bin\psql.exe" --version
   & "C:\Program Files\ClamAV\clamscan.exe" --version
   ```

   `node -v` must print `v22.something`.

---

## Part 2: Folders, scanner signatures and database (friend's PC)

### 2.1 Test folders *(admin)*

```powershell
mkdir C:\TWD-Test\Uploads, C:\TWD-Test\Scanner\database, C:\TWD-Test\Logs
icacls C:\TWD-Test /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" "$($env:USERNAME):(OI)(CI)M"
```

The second line makes the folder private: only Windows itself (SYSTEM), administrators and
the signed-in user can open it. The app refuses to start uploads otherwise. At the office the
third entry is `twdsvc` instead of a person.

### 2.2 Malware signatures

Create `C:\TWD-Test\Scanner\freshclam.conf` in Notepad, with these two lines:

```text
DatabaseDirectory C:\TWD-Test\Scanner\database
DatabaseMirror database.clamav.net
```

Then download the signatures. This takes a few minutes, about 300 MB:

```powershell
& "C:\Program Files\ClamAV\freshclam.exe" --config-file="C:\TWD-Test\Scanner\freshclam.conf"
```

### 2.3 Database

Enter the `postgres` password from step 1.2 when asked. Replace `TestPass123` with a
password of your own and use it again in Part 3:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h 127.0.0.1 -c "CREATE ROLE twd LOGIN PASSWORD 'TestPass123'"
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h 127.0.0.1 -c "CREATE DATABASE twd OWNER twd ENCODING 'UTF8' TEMPLATE template0"
```

---

## Part 3: Install the application (friend's PC)

### 3.1 Get the code

On GitHub, open the repository → **Code → Download ZIP**, signed in as yourself. Don't sign
in to GitHub on the friend's PC; bring the ZIP on a USB stick instead. Unzip it so that
`package.json` sits directly in `C:\TWD-App\current`.

```powershell
cd C:\TWD-App\current
npm ci
copy .env.example .env.local
notepad .env.local
```

### 3.2 Fill in `.env.local`

Change these lines and leave the rest as they are:

```text
NEXT_PUBLIC_SITE_URL=http://localhost:3000
DATABASE_URL=postgresql://twd:TestPass123@127.0.0.1:5432/twd
DIRECT_URL=postgresql://twd:TestPass123@127.0.0.1:5432/twd
DOCUMENT_STORAGE_ROOT=C:/TWD-Test/Uploads
DOCUMENT_SCANNER_EXECUTABLE=C:/Program Files/ClamAV/clamscan.exe
DOCUMENT_SCANNER_DATABASE=C:/TWD-Test/Scanner/database
PG_DUMP_EXECUTABLE=C:/Program Files/PostgreSQL/17/bin/pg_dump.exe
PG_RESTORE_EXECUTABLE=C:/Program Files/PostgreSQL/17/bin/pg_restore.exe
```

Use forward slashes `/` in these paths, not `\`. Leave the four `DOCUMENT_PYTHON` /
`PDFTOTEXT` / `PDFTOPPM` / `TESSERACT` lines empty: automatic descriptions are off on Windows.

### 3.3 Create the tables, check storage, build

```powershell
npx prisma migrate deploy
npm run storage:check -- --init
npm run build
```

- `migrate deploy` must end with "All migrations have been successfully applied".
  **Only on this throwaway database.** The real server's database is filled by
  `db:move-to-local` instead, which refuses a database that already has tables.
- `storage:check` must end successfully. It tests the private folder, NTFS hard links, and
  that ClamAV accepts a clean PDF but rejects a virus test file and a password-protected ZIP.
  - ⚠️ **Possible problem: Windows Defender.** If it fails at the virus-test step (a missing
    file, or Defender shows a "threat found" pop-up), Defender deleted the harmless EICAR test
    file before ClamAV could see it. **Write this down: the office PC will do the same.** For
    this test only you may add a Defender exclusion for `C:\TWD-Test\Uploads` (Windows
    Security → Virus & threat protection → Exclusions) and run it again.
  - "grants access to Users / Authenticated Users": step 2.1 was skipped or failed.

### 3.4 Create the first administrator

A new database has no accounts at all, so the first one is added by hand. Open the database:

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U twd -h 127.0.0.1 -d twd
```

Paste these lines, then type `\q` to leave:

```sql
INSERT INTO organizations (id, name, type) VALUES (gen_random_uuid()::text, 'Tanauan Water District', 'TWD');
INSERT INTO users (id, "orgId", name, email, username, role, status, "activatedAt")
SELECT gen_random_uuid()::text, id, 'Test Admin', 'admin@test.local', 'admin', 'ADMIN', 'ACTIVE', now()
FROM organizations WHERE type = 'TWD';
```

Now give that account a one-time code. The first command shows the admin's `id`; copy it
into the other two:

```powershell
npm run accounts -- list
npm run accounts -- issue-code --email admin@test.local --purpose reset --actor <the id>
npm run accounts -- issue-code --email admin@test.local --purpose reset --actor <the id> --apply
```

The last command prints a **one-time code**. Copy it now; it is shown only once and works
for 24 hours. If you lose it, run that command again.

---

## Part 4: First test, on the friend's PC only

```powershell
npm run serve
```

Leave that window open. In a browser **on the friend's PC**:

1. Open `http://localhost:3000/reset-password`, enter the code and choose a password.
2. Sign in as **`admin`** with that password. You land on the dashboard.

If this works, the app, the database and sign-in are fine. Stop the app with **Ctrl+C**
before Part 5.

---

## Part 5: Make it reachable from your laptop (the GM's side)

### 5.1 Find the friend's PC's address

```powershell
ipconfig
```

Use the **IPv4 Address** of the Wi-Fi or Ethernet adapter, for example `192.168.1.50`.
Also set that network to **Private**: Settings → Network & Internet → (your network) →
Properties → Network profile type: Private.

### 5.2 Rebuild for the HTTPS name

In `.env.local` change one line:

```text
NEXT_PUBLIC_SITE_URL=https://twd-docs
```

Then build again, since this value is baked into the build:

```powershell
npm run build
```

### 5.3 Caddy (the HTTPS front door)

Copy `C:\TWD-App\current\deploy\Caddyfile` to `C:\caddy\Caddyfile`. In it, replace
**`192.168.1.20`** with the friend's real IP. It appears **twice**: on the site line and on
the `bind` line.

### 5.4 Firewall *(admin)*

```powershell
New-NetFirewallRule -DisplayName "TWD TEST HTTPS" -Direction Inbound -Protocol TCP -LocalPort 80,443 -RemoteAddress LocalSubnet -Profile Private -Action Allow
New-NetFirewallRule -DisplayName "TWD TEST block app and database ports" -Direction Inbound -Protocol TCP -LocalPort 3000,5432 -Action Block
```

### 5.5 Start both

Window 1:

```powershell
cd C:\TWD-App\current
npm run serve
```

Window 2:

```powershell
cd C:\caddy
.\caddy.exe run --config Caddyfile
```

If Windows asks whether Caddy may use the network, allow **Private networks** only.

### 5.6 Set up your laptop

1. **Name lookup.** Add one line to the hosts file, with the friend's real IP:

   ```text
   192.168.1.50  twd-docs
   ```

   - Mac: `sudo nano /etc/hosts`
   - Windows: open Notepad as administrator, then `C:\Windows\System32\drivers\etc\hosts`

2. **Trust Caddy's certificate.** On the friend's PC the file is
   `%AppData%\Caddy\pki\authorities\local\root.crt`; paste that into File Explorer's address
   bar. Copy `root.crt` to your laptop by USB, then:
   - Mac:
     ```bash
     sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain root.crt
     ```
   - Windows *(admin)*: `certutil -addstore -f Root root.crt`

   Use Chrome, Edge or Safari for the test. Firefox keeps its own certificate list.

3. Open **`https://twd-docs`**. It must load **with no certificate warning**. Never click
   through a warning on this system: it means you are not talking to the server you trust.

---

## Part 6: Test checklist

Tick each one. Do the starred (★) ones **from your laptop**.

**Network and security**
- [ ] ★ `https://twd-docs` opens with a padlock and no warning.
- [ ] ★ `http://192.168.1.50:3000` (the friend's IP) does **not** open.
- [ ] ★ `http://twd-docs` switches to `https://` by itself.

**Sign-in**
- [ ] ★ Sign in as `admin`.
- [ ] ★ Sign out, type a wrong password once (you get one short error line), then sign in
      again.

**Accounts**
- [ ] Under **User accounts → + New user**, create a **GM** with a temporary password.
- [ ] ★ Sign in as the GM. The app makes you choose a new password before anything else.
- [ ] As admin, issue a **reset code** for the GM. ★ The GM uses it at
      `https://twd-docs/reset-password` and signs in with the new password.

**Projects and files** (as the GM from the laptop, and as admin on the friend's PC)
- [ ] Create a project with a title and description.
- [ ] Upload one each of PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), JPEG, and a ZIP.
- [ ] Upload several files at once with the upload tray, and drag a file onto the project
      drawer.
- [ ] Click each file: the viewer opens it in the app, not in a new tab. Download each one.
- [ ] **Refused files.** Each must be refused with a clear reason. On Windows, PowerShell
      makes the test files:

      ```powershell
      $f=[IO.File]::Create("$HOME\Desktop\too-big.pdf"); $f.SetLength(22MB); $f.Close()
      copy C:\Windows\System32\notepad.exe $HOME\Desktop\notepad.pdf
      ```

      - [ ] `too-big.pdf`, over the 20 MB limit
      - [ ] `notepad.pdf`, a program renamed to look like a PDF
- [ ] **Mark as completed**: the project becomes read-only (no upload area). **Reopen** brings
      it back.
- [ ] **Archive** a project: it moves to the Archive. **Restore** returns it.
- [ ] Both users see each other's uploads, and the project's *Recent activity* names who did
      what.

**Speed**
- [ ] Note how long one upload takes. With `clamscan` about 10 seconds per file is expected
      (see deploy/README.md §3 about the faster `clamd`).

---

## Part 7 (optional): Run it as Windows services and survive a restart

This tests `deploy/windows/twd-app.xml`, which has never been run. Do it if you have time.

1. Stop both windows from Part 5.5 with Ctrl+C.
2. Download **WinSW-x64.exe** (version 2.x) from github.com/winsw/winsw → Releases. Put it in
   `C:\TWD-App\services\` renamed to `twd-app.exe`. Copy `deploy\windows\twd-app.xml` there too.
3. Edit `twd-app.xml`:
   - `<workingdirectory>` → `C:\TWD-App\current`
   - `<logpath>` → `C:\TWD-Test\Logs`
   - Uncomment the `<depend>postgresql-x64-17</depend>` line. Check the PostgreSQL service's
     real name in services.msc.
4. *(admin)*:

   ```powershell
   cd C:\TWD-App\services
   .\twd-app.exe install
   .\twd-app.exe start
   sc.exe create caddy start= auto binPath= "C:\caddy\caddy.exe run --config C:\caddy\Caddyfile"
   sc.exe start caddy
   ```

   Both run as the built-in SYSTEM account for this test. At the office the app runs as `twdsvc`.
5. ⚠️ **As a service, Caddy creates a new certificate authority.** Its root certificate is now
   `C:\Windows\System32\config\systemprofile\AppData\Roaming\Caddy\pki\authorities\local\root.crt`.
   Trust that one on the laptop as in step 5.6.
6. **Restart the friend's PC and don't sign in.** From the laptop, `https://twd-docs` must
   work within a couple of minutes.

---

## Part 8: Clean up afterwards

On the friend's PC *(admin)*:

```powershell
# only if Part 7 was done
C:\TWD-App\services\twd-app.exe stop; C:\TWD-App\services\twd-app.exe uninstall
sc.exe stop caddy; sc.exe delete caddy

Remove-NetFirewallRule -DisplayName "TWD TEST HTTPS"
Remove-NetFirewallRule -DisplayName "TWD TEST block app and database ports"
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h 127.0.0.1 -c "DROP DATABASE twd" -c "DROP ROLE twd"
Remove-Item -Recurse -Force C:\TWD-App, C:\TWD-Test, C:\caddy
```

Remove any Defender exclusion you added, and uninstall PostgreSQL, ClamAV and Node.js if your
friend doesn't want them.

On your laptop:
- Remove the `twd-docs` line from the hosts file.
- Delete the Caddy certificate.
  - Mac: Keychain Access → System → search "Caddy" → delete.
  - Windows: `certmgr.msc` → Trusted Root Certification Authorities → find "Caddy Local
    Authority" → delete.

## What this test does not cover

The nightly backup and restore (deploy/README.md §8 and §9 items 6–8), the real `twdsvc`
account and BitLocker drive, and moving the real data off Supabase (§10). Those happen on
the office PC itself.
