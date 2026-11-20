# Performance and stability pass — 20 November 2026

A measured pass over the whole app, run against a production build on a disposable
database holding about **10× a realistic load**. Three real bottlenecks were found and
fixed. The biggest one, malware scanning, is fixed in code but **only takes effect
once the scanner is switched over on the server PC**. That step is an operator
decision, explained below. Everything else was already fast, and the figures are below
so the next pass can start from numbers.

## How it was tested

- **Build:** a production build (`next build` + `next start`) on port 3100, kept apart
  from the dev server on :3000.
- **Database:** `twd_qa`, the disposable database from the 19 Nov QA audit. It was
  migrated to current and loaded with **2,016 projects and 24,000 files**. Document
  storage pointed at a scratch folder.
- **Your data:** your `twd` database and real document storage were never written to.
- **Scanning:** real ClamAV 1.5.4 with the live signature set, run both as `clamscan` and
  as a scratch `clamd` daemon.
- **Browser:** the app's browser pane at desktop width and at 375 px. Checked: Navigation
  Timing, layout-shift and long-task observers, the network log, and the console.
- **Automated checks:** typecheck, ESLint, 514 unit tests, and 22 integration tests on
  `twd_qa`.

## Fixed

### 1. Uploads waited ~10 seconds per file on the malware scanner

`clamscan` loads its entire signature database for every file. Measured times:

| Scanner | One small file (end to end, `/uploads`) | Memory per scan |
|---|---|---|
| `clamscan` (current setting) | **8.3–13.5 s** | ~800 MB peak |
| `clamdscan` → `clamd` daemon | **40–50 ms** (416 ms first); a 15 MB file in 1.3 s | ~1 GB held by the daemon, constant |

`DOCUMENT_SCANNER_EXECUTABLE` may now name `clamdscan`. Files are **streamed** to the
daemon, so `clamd` never needs access to the private storage folder. The upload policy
`clamscan` is given on the command line has to be in `clamd.conf` instead
(`CLAMD_POLICY` in `lib/server/documents/runtime.mjs`).

To stop a weakly configured daemon from passing, `npm run storage:check` now also
requires that **a password-protected ZIP is rejected**. Without `AlertEncrypted`, the
check fails and prints the missing lines.

Results, verified both ways:
- A properly configured daemon passes the check.
- A daemon without `AlertEncrypted` fails it.
- EICAR inside a ZIP is rejected through the app.
- `clamscan` mode is unchanged and still passes.

**Setup steps:** `deploy/README.md` §3, "Faster scanning with the ClamAV daemon".

🟡 **The daemon has not been tried on a Windows PC.** The trade is about 1 GB of RAM held
all the time, on a PC somebody also works on. That is your call, so nothing switches
until `.env.local` is changed.

### 2. Opening a project's drawer re-rendered the whole Projects page on the server

The card and sidebar links were ordinary `<Link>`s to `?project=<id>`, which caused two
kinds of extra work:

- Every open or close was a server navigation: it re-ran the card query over every file,
  only to draw the same grid again.
- The drawer then fetched its own data on top of that.
- On every screen, each visible card and recent-project link also **prefetched** that
  page.

`ProjectDrawerLink` (`app/(app)/_components/project-drawer-link.tsx`) now writes the URL
with `history.pushState`, which Next folds into its router. The drawer opens with
**one request**: its own data, at 22–73 ms warm.

Unchanged:
- Back and Forward open and close it.
- Middle-click and "open in new tab" use the real `href`.
- From another screen, the link is still an ordinary navigation.

The recent-projects links now **keep the current view**. Opening one while looking at
the Archive stays on the Archive; before, it dropped the filter. Closing goes through
`replaceState`, as before but without a server round trip.

### 3. Every uploaded file refreshed the whole page

The upload tray called `router.refresh()` after each saved file, so 20 files meant 20
full re-renders of the shell and grid, competing with the next upload. Now:

- the open drawer still updates per file (one small query);
- the page refreshes **once, when the queue drains**;
- progress events re-render the tray only when the shown percentage changes.

Measured with 4 files dropped into a drawer: all saved in **613 ms**, the drawer updated
4 times, and the page refreshed once.

### Smaller fixes

- **An integration suite could reach the live database.**
  `registry.integration.test.ts` read `DATABASE_URL` from `.env.local`, which is the live
  `twd` database. During this pass, only a missing test account stopped it before it
  wrote anything. That was checked: no `__itest__` rows, and no audit rows from the run.
  It now requires `TWD_TEST_DATABASE_URL` on localhost, like the auth suite, and refuses
  otherwise.
- **The file-description poller kept running in background tabs.** It re-rendered the
  file page every 5 s even when the tab was hidden. Now it skips hidden tabs.
- **Every `next start` printed a "workspace root" warning.** This was caused by a stray
  `package-lock.json` in the home folder. `outputFileTracingRoot` now pins the app
  folder.
- **The health report could not read daemon signature dates.** `npm run repository`
  now passes the daemon's config file when it asks for the signature date.

## Measured and left alone

At 2,016 projects and 24,000 files, median of 6 warm requests, full HTML response:

| Route | Median | Max |
|---|---|---|
| `/dashboard` | 41 ms | 78 ms |
| `/projects` (and search, date range, page 150) | 25–28 ms | 30 ms |
| `/projects?filter=all&page=99999` (past the end) | 39 ms | 42 ms |
| `/projects/<id>`, activity tab, file details | 21–23 ms | 36 ms |
| `/projects/new`, `/users` | 22–24 ms | 28 ms |

On `/projects` in the browser:
- **Layout shift:** 0.
- **Long tasks:** none.
- **LCP:** 740 ms, on localhost.
- **JavaScript:** 265 KB compressed.
- **Preview libraries:** JSZip and docx-preview are already loaded only when a preview
  opens.

None of this justifies virtualization, more caching or extra pagination. The heaviest
SQL is the "last updated" figure, which `PROJECT_STATS` recomputes from all files on each
request. It took 16–23 ms at this scale. If the archive ever reaches hundreds of
thousands of files, a maintained `projects."lastActivityAt"` column is the next step. It
is not needed today.

No console errors or server errors were logged during the pass.

## Left for you

- **Whether to switch the server PC to the ClamAV daemon.** See fix 1 and the deploy
  guide.
- **`twd_qa` still holds the 2,000 load-test projects** (ids `perf-p-*`), which are
  useful for the next performance pass. `dropdb twd_qa` removes the whole database.
