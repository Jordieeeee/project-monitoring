# TWD interface consistency, alignment and performance report

11 October 2026. Implemented in the existing project-monitoring checkout. No production configuration changes, database migrations, data deletions, dependency additions or file imports were performed.

## A. UI/UX improvements

The actual Admin implementation was inspected at `/Users/dan/TWD-ADMIN/client/src/utils/palette.js`, `client/src/index.css`, `client/src/components/Layout.jsx` and `client/src/components/Sidebar.jsx`. The palette file and the components that consume it are authoritative. The unused older Tailwind extension contains different colors and was not copied.

The screenshots supplied with this request depict the previous project-monitoring interface. The second screenshot exposes the mismatch between an 80px sidebar brand block and a 64px content header. This report uses that screenshot to identify the alignment defect and the Admin implementation for colors; it does not claim pixel-for-pixel browser verification.

| Before | After | Why |
| --- | --- | --- |
| Sidebar brand minimum height 80px; content header 64px | Both use `--app-header-height: 5rem` | Bottom edges align, including text wrapping in the brand block |
| Existing navy header and near-white sidebar | Admin's white header and blue-gray sidebar | Matches the actual Admin source, rather than reproducing the old screenshot colors |
| Pale active navigation fill | Source primary blue with white active label | Matches Admin's selected navigation treatment |
| Header stretches while page content stops at `max-w-7xl` | Header, page and footer share the width limit and safe-area gutter utility | Horizontal alignment stays consistent on large displays |
| Tables switch based on viewport width | Tables/cards switch at a 56rem page-container width | Sidebar space is included in the decision; tablet content does not inherit a desktop table solely because the screen is wide |
| Summary grids use viewport breakpoints | Summary and lower panels use page-container queries | Cards respond to usable content width |
| Primary hover uses translucent blue | Exact Admin hover `#153F6F` | Shared buttons use consistent hover ink |
| Cards use a foreground-derived outline | Shared border token | Cards, tables and forms share the Admin decorative border |
| Long project title can force its flex row | Title has `min-w-0` and word wrapping | Buttons wrap without colliding with long titles |

### Color tokens

The light theme maps the existing semantic CSS API to these source values. Buttons, cards, forms, tables, popovers and navigation consume those shared variables.

| Role | Admin source value |
| --- | --- |
| Page background | `#E8F1F8` |
| Sidebar | `#B8CCE0` |
| Surface/header | `#FFFFFF` |
| Primary action and selected navigation | `#1A4F8B` |
| Primary hover | `#153F6F` (Admin `index.css`) |
| Main text/headings | `#0D2E5C` |
| Focus/accent | `#4A90C4` |
| Source muted color | `#6B8CAE` |
| Secondary/hover background | `#EAF2FB` |
| Decorative border | `#D4E3F0` |
| Success | `#1A7A4A` |
| Warning | `#E67E22` |
| Danger | `#C0392B` |

Two deliberate readability choices use other colors from that same palette: small secondary text uses primary blue, and input boundaries use accent blue. The source muted blue against its sidebar measures only 2.13:1; primary blue there measures 5.03:1. Primary on white measures 8.28:1, heading on page background 11.76:1, and input boundary on white 3.46:1. These are static sRGB calculations, not a complete rendered contrast audit. Existing violet ongoing-status tokens remain to distinguish record status from navigation; labels and workflow meanings are retained. The existing dark appearance is preserved with matching dark header surfaces because the Admin source supplies no dark palette.

No dashboard, project tab, upload entry point or authorized account/lifecycle action was removed.

## B. Performance investigation

### Confirmed findings

The dashboard loads its portfolio and overview concurrently, but overview previously issued three independent project-count calls. Initial read-only measurements showed about 35ms per count, while `EXPLAIN ANALYZE` measured PostgreSQL execution of the ongoing-project count at 0.049ms over five rows. The paired experiment later measured about 40ms per simple call. This identifies database/network/driver round-trip overhead as a measurable cost; it does not isolate the individual contributions of those layers.

The query plan uses a sequential scan on the five-row table. A status index already exists; a scan this small is reasonable. There is no evidence justifying a new index or schema migration.

The project Overview performed an additional full project read in the maintenance panel after the page had already loaded authorized project details. The panel also loaded selectable personnel for GM users and archived projects although neither presents those editors. Those unnecessary reads were identified directly in the source.

Portfolio curve reads selected issue text although portfolio rows never display it. That data was removed from portfolio/index selection, while the individual project monitoring view retains issue text.

### Frontend and loading findings

Dashboard data is read by Server Components; there is no dashboard client polling loop or client data-fetching effect. Charts use server-rendered SVG, with no chart-library dependency. Branding already uses Next Image. Authentication already uses request-scoped `React.cache`, and remains unchanged.

The production dashboard client-reference manifest contained nine unique candidate chunks: 233,229 bytes uncompressed and 81,585 bytes gzip before this change. Afterward it contains 233,234 bytes and the same 81,585 gzip bytes. These are manifest candidates, not a browser network-transfer measurement. There is no measured bundle reduction or evidence that a large chart bundle causes this issue.

Development logs show on-demand page compilation. They provide no reliable request duration for attributing the reported loading delay to compilation. Development compilation, remote authentication, connection cold starts and browser rendering remain unmeasured contributors. The existing log sample contains no errors, but is not a fresh browser console acceptance run.

## C. Implemented optimizations

- Overview counts use one status aggregate instead of three counts. Total still includes archived records; ongoing/completed and internal draft definitions are unchanged.
- The maintenance panel consumes the page's authorized project result. It queries only milestone fields needed for that panel; no additional project row is fetched.
- Personnel choices are fetched only for editable Admin records. Existing responsible names and historical milestones remain visible to both roles.
- Monitoring and maintenance render through independent Suspense boundaries after the project access check. Their work can start independently and project information can stream while remaining sections load. This is not counted as a measured page-speed improvement.
- Portfolio/index queries omit unused issue text; individual monitoring keeps it. The current sample payload for the official curve query fell from 1,913 to 1,753 JSON bytes.
- No cross-request data cache was introduced. Writes continue using existing revalidation and every protected data/action boundary retains authentication. No authorization checks were skipped to obtain speed.

### Files modified in this task

UI and tokens: `app/globals.css`, `app/(app)/layout.tsx`, `_components/main-nav.tsx`, `_components/page-shell.tsx`, `_components/app-footer.tsx`, `dashboard/page.tsx`, `projects/[id]/page.tsx`, `projects/_components/internal-project-panel.tsx`, `components/data-table.tsx`, and shared `components/ui/button.tsx`, `card.tsx`, `table.tsx`.

Data reads: `lib/server/projects/workspace.ts`, `lib/server/projects/queries.ts`, `lib/server/dashboard/queries.ts`.

Verification: existing workspace/dashboard tests updated; `lib/server/projects/__tests__/internal-panel.test.ts` and opt-in `workspace-performance.integration.test.ts` added. Documentation: this report and `docs/project-workspace-ui.md`.

## D. Performance comparison

The controlled comparison runs the previous read implementation and the optimized implementation in alternating order on the configured database. Both use the same read-only transaction and records, serialize adapter calls on that connection, perform two warmups and seven measured runs per role/implementation, and use an existing authorized profile. Authentication is mocked for this isolated query measurement. No fixture rows or mutations are used.

| Dashboard query workload | Before median | After median | Reduction | Prisma calls |
| --- | ---: | ---: | ---: | --- |
| Admin | 529.3ms | 453.9ms | 14.2% | 9 → 7 |
| GM | 485.7ms | 407.0ms | 16.2% | 8 → 6 |

Output fingerprints match before and after for both roles, covering returned portfolio rows and overview figures/latest/activity. Calls are Prisma model operations; relation loading can issue additional SQL statements internally.

These results measure a serialized, warm database workload, **not HTTP page loading, authentication, rendering, browser navigation, or Core Web Vitals**. The application can run reads concurrently on multiple connections, so the percentages must not be presented as page-load improvements. An initial separate before/after run produced noisy results, including a GM regression; that run was retained and replaced as the reporting basis by the alternating experiment.

Evidence artifacts:

- `/Users/dan/.codex/artifacts/twd-workspace-perf-paired.json`
- `/Users/dan/.codex/artifacts/twd-workspace-perf-before.json`
- `/Users/dan/.codex/artifacts/twd-workspace-perf-after.json`
- `/Users/dan/.codex/artifacts/twd-client-chunks-before.json`
- `/Users/dan/.codex/artifacts/twd-client-chunks-after.json`
- `/Users/dan/.codex/artifacts/twd-palette-validation.json`

## E. Testing results and remaining validation

- **436 unit tests across 30 files passed.** Coverage includes existing authentication/access, projects, publishing, revisions, document rules and account-management checks, with new regression checks for grouped totals and maintenance query behavior. These are hermetic tests, not live CRUD operations.
- **Two existing read-only database integration checks passed:** current project/monitoring/document/history/progress queries and schema compatibility, with transaction write protection confirmed.
- **One read-only paired benchmark test passed:** both roles, consistent output and two fewer calls.
- **Lint passed with no output; production build and TypeScript passed.** All 21 static pages and dynamic routes compiled.
- **Diff whitespace validation passed.** Source palette values and the shared header-height count were checked. Generated production styles contain the height, gutter and container-query rules.

The existing Prisma/pg read-only integration run emitted the previously observed adapter concurrency deprecation warning about `pg@9`. It did not fail the checks. No driver upgrade was attempted as part of UI work.

Live browser access was previously declined in this task and was not retried through another mechanism. Responsive behavior and alignment were validated in source/compiled styles, not by new screenshots or interactive viewport checks. Browser console/network inspection, authenticated route timing, keyboard/drawer acceptance and real device checks remain unverified. Live creation/editing/publication and upload operations were not performed on the historical database. Upload/scanner/backup acceptance remains a separate dedicated-host check; this task does not alter storage behavior.

Recommended next validation is a signed-in production-mode browser run under consistent network/cache conditions, measuring both roles before attributing any remaining delay. Continue retaining per-request security checks. Reassess pagination of the portfolio/curve inputs when project/history volume grows; current five-project data does not justify adding virtualization, a new cache service or indexes speculatively.
