# TWD performance investigation — 11 October 2026

Measured database work improved substantially. The exact origin of the reported **600 ms** is still unverified: the request does not identify the operation or timing metric, and live browser access was previously declined. Database timings below are **not** page-load, TTFB, LCP, HTTP response or navigation timings. The investigation does not establish that 600 ms is inherently unacceptable.

## A. Root cause analysis

### Confirmed database costs

An alternating read-only benchmark measured a trivial `SELECT 1` at approximately **38.4 ms median**. `EXPLAIN (ANALYZE, BUFFERS)` measured the original page statements at **0.019–0.173 ms** of PostgreSQL execution. The revised Dashboard statement executed in **0.181 ms**. Most measured query latency therefore lies outside SQL execution, in the combined connection/driver/database-network round trip. This does not individually separate driver overhead, transport, pooler waiting or network distance.

The snapshot contained **five visible projects and one stored document**. Plans use appropriate sequential scans on these small tables and existing indexes for version identity and related records. There is no measured basis for adding indexes or changing the schema.

| Affected function | Evidence | Consequence |
| --- | --- | --- |
| `getDocumentDashboard`, `lib/server/dashboard/queries.ts` | Four data statements inside an interactive transaction; all use one connection | `Promise.all` cannot make that connection execute its queries simultaneously. Each statement incurs another round trip. Transaction begin/isolation/commit add further operations outside the benchmark timings. |
| `listDocuments`, `lib/server/documents/queries.ts` | Latest version metadata is loaded, then current-version metadata is fetched again even when version numbers match | The sample page incurred seven SQL data statements, including a redundant version/uploader lookup. |
| `ProjectsPage`, `app/(app)/projects/page.tsx` | Project list is awaited before independent status totals start | List and count latency accumulate on the critical path despite available independent connections. |
| `listProjects`, `lib/server/projects/queries.ts` | List selection includes budget, contractor and schedule fields that the current list does not display | Sample row JSON was 1,896 bytes; the required selection is 1,104 bytes, a 41.8% reduction. This is query-result JSON, not measured browser/RSC transfer savings. |
| Server/profile authorization | Each user-with-organization lookup uses two SQL statements, about 78 ms combined | This remains a material cost. Supabase session validation is additional and unmeasured. Authorization was retained. |

`getCurrentUser` already uses request-scoped React `cache`. Calls in a page and its layout can reuse it, but the proxy and server authorization remain separate boundaries. Removing account-state checks or replacing remote `getUser` validation speculatively could weaken immediate account/session controls.

### Frontend, API and storage audit

- Dashboard, Projects and Documents load through Server Components; there is no ordinary list polling/fetch effect. Links and GET search forms use Next client navigation. File preview/download links intentionally use native anchors to avoid prefetching protected bytes.
- Documents already paginate at 40 records; historical attachments paginate at 30 and activities at 30. Project listing is unbounded, but this five-project sample does not justify virtualization or a new pagination workflow. Reassess that at realistic larger volumes.
- The latest/current version queries are batched per page, rather than one query per document. The removed duplicate lookup was additional batched work, not an N+1 loop.
- Normal discovery reads metadata/descriptions from PostgreSQL. File contents are read for an explicit protected delivery or a queued description job. Description extraction uses `after` and a durable CLI worker, with asynchronous file operations and a child process. It is not awaited by the page query; recovery scheduling remains available.
- Description status refresh runs every five seconds only while work is pending and stops after twelve attempts. User search has a debounce; date controls have a minute-boundary timer. These are purposeful, not a fixed 600 ms navigation delay.
- Password recovery has a deliberate **1,200 ms** response floor that protects against account enumeration. It does not apply to normal page navigation and was preserved.
- Shared UI transitions use roughly 120–180 ms CSS durations. There is no minimum page-loader duration or sleep in normal page queries. No artificial page delay was found to remove.
- A real **74,466-byte** local file, opened with existing no-follow, size and SHA-256 verification, measured **5.31 ms on the first sampled invocation**, **0.49 ms warm median**, **0.77 ms warm p95**. This is filesystem verification, not full download HTTP latency or a disk-cache-cold test. Large-file performance remains unmeasured.
- Production client-reference manifest candidates total about **82.7 KiB gzip for Dashboard**, **86.6 KiB for Projects**, and **104.6 KiB for Documents**. These include shared candidate chunks, not browser-observed transfers. No browser execution/paint profile demonstrates a client-bundle or rerender bottleneck, so no speculative memoization, animation change or dependency replacement was made.

## B. Implemented fixes

1. **One Dashboard SQL snapshot.** One SELECT returns the project total, grouped MIME counts and six recent current READY versions. The total document count is derived from all MIME groups, including historical formats. PostgreSQL gives one statement a consistent snapshot; a multi-statement transaction is unnecessary here. Deleted projects/documents remain excluded, archives remain included, and failed replacements do not replace successful current uploads.
2. **Reuse current document metadata.** When the latest selected version equals `currentVersionNo`, it supplies the current version directly. Only unresolved records require a second lookup. A map assembles those fallbacks. Failed/pending replacement history and prior available versions remain visible.
3. **Parallel Projects reads.** The page starts the independent authorized list and status aggregate together. Authentication remains checked within each query and deduplicated within the request.
4. **Narrow project-list selection.** Only displayed fields and filtered document counts are selected. Search still examines name, location and contractor; project details/editing still load their required information.

The output equivalence check caught an eight-hour timezone shift during development of the JSON snapshot. PostgreSQL's UTC DateTime JSON lacked a timezone suffix. The final mapper explicitly interprets those values as UTC, preserves explicit offsets, and has regression coverage. Final paired results match the original output.

No cross-request cache was introduced. Existing mutation revalidation continues to expose updates promptly. No runtime dependencies, migrations, production configuration changes or record mutations were required.

## C. Performance comparison

### Alternating warm samples

Each implementation had **15 measured runs** in alternating order on the same read-only Repeatable Read snapshot and dataset. Values are milliseconds. Authentication is mocked to an actual active internal profile. Query/result assembly is measured; HTTP, React rendering and browser work are excluded. A single connection intentionally serializes database work for this comparison. Dashboard transaction setup/commit overhead is excluded for both implementations. With 15 observations, the reported nearest-rank p95 is the maximum sample and is not a robust long-term service percentile.

| Database workload | Before median | After median | Before p95 | After p95 | Interpretation |
| --- | ---: | ---: | ---: | ---: | --- |
| Dashboard | 156.65 | 39.81 | 230.72 | 44.45 | **74.6% lower median; four data statements → one** |
| Documents | 267.28 | 191.23 | 282.83 | 198.07 | **28.5% lower median; seven data statements → five** |
| Projects, one connection | 119.58 | 118.68 | 163.33 | 412.49 | Same three data statements; no meaningful speed claim on one connection. The outlier is retained. |
| Project search | 117.55 | 116.08 | 284.46 | 122.69 | Same statement count; difference treated as noise |
| Document search + PDF filter | 193.85 | 194.88 | 198.88 | 220.33 | No improvement for this sample result set |
| Scoped project document listing | 230.60 | 229.84 | 232.75 | 234.31 | No meaningful improvement; this scoped page did not need the duplicate current lookup |
| User/profile + organization | 78.65 | 77.89 | 90.64 | 87.40 | Unchanged authorization path |
| Proxy profile + organization type | 77.58 | 77.37 | 88.54 | 78.13 | Unchanged authorization path |
| Trivial database round trip | 38.39 | 38.51 | 40.08 | 67.91 | Unchanged infrastructure; outlier retained |

Output fingerprints match for every paired workload. Project comparison fingerprints cover displayed fields and counts; omitted unused fields are compared separately as payload-size reduction.

### Projects on independent connections

A separate alternating comparison pinned two real read-only connections, one for the list and one for status totals. It excludes guard transaction setup and authentication. It measures exactly the independent data stages affected by the page change, rather than a whole page.

| Project read stages | Before | After | Reduction |
| --- | ---: | ---: | ---: |
| Median | 118.06 | 81.58 | **30.9%** |
| p95 | 123.82 | 84.52 | 31.7% |
| First sampled invocation | 130.63 | 83.81 | Single observations, not a cold-load benchmark |

### First-invocation and missing end-to-end measurements

The initial separate baseline/optimized runs recorded Dashboard **179.91 → 44.42 ms**, Projects serialized reads **130.28 → 126.36 ms**, Documents **283.80 → 187.88 ms**, project search **124.08 → 113.02 ms**, document search **219.97 → 189.98 ms**, and scoped documents **233.41 → 219.04 ms**. Connections were already initialized; these are first workload invocations, not cold page loads. Adapter initialization varied **58.61 → 102.84 ms**, illustrating that startup/network conditions vary. The alternating results above are the reporting basis.

| Requested measurement | Status |
| --- | --- |
| Initial HTML/page load, cold and warm | Not measured |
| Browser navigation, cached route navigation, UI response time | Not measured |
| TTFB, LCP, JS execution, paint and component rerenders | Not measured |
| Supabase session validation and complete HTTP API response time | Not measured |
| Data-query latency and PostgreSQL plans | Measured above |
| Verified local file read | Measured above |

The reported 600 ms could include several of these layers. The measured round trips are a confirmed contributor, but the exact total cannot be attributed without the missing request/browser trace. Suggested 100/200/500 ms targets are not presented as achieved end-to-end guarantees.

## D. Testing, artifacts and remaining work

- **430 hermetic tests across 35 files passed**, including authorization boundaries, recovery, filtered/trash access, failed replacement fallback, upload safety, description handling, lifecycle and version history.
- New checks assert a single authorized Dashboard statement, UTC timestamp handling, unknown-format totals, reuse of selected versions, fallback only for unresolved versions, and concurrent Projects read initiation.
- An isolated PGlite SQL test passed with empty, archived, deleted-parent/deleted-document, failed-only, failed-replacement, unknown-format and bounded recent-upload fixtures. This never writes to the configured database.
- The paired real-database benchmark and independent-connection/file-read benchmark passed. Database transactions explicitly asserted `transaction_read_only=on`; description scheduling was mocked, so measurements could not start jobs or mutate historical records.
- **Lint, TypeScript and production build passed.** No live browser console or authenticated CRUD acceptance run was performed. An existing development server is running at port 3000 after build verification; a duplicate startup exited without replacing it.

Evidence is saved privately under `/Users/dan/.codex/artifacts/twd-performance-20261011/`: `before.json`, `after.json`, `paired.json`, `parallel-and-file.json`, `client-chunks.json`, statement execution plans, original query sources, benchmark sources and isolated SQL fixtures. Initial nonpaired results are retained; the preliminary `after.json` predates the UTC conversion repair. Use `paired.json` for final correctness and performance evidence. The final paired comparison controls output equality and alternating order.

From the repository, the stored comparisons can be repeated using the already-installed Vitest runtime:

```sh
TWD_PERF_PHASE=paired ./node_modules/.bin/vitest run --config /Users/dan/.codex/artifacts/twd-performance-20261011/config.mts
./node_modules/.bin/vitest run --config /Users/dan/.codex/artifacts/twd-performance-20261011/parallel.config.mts
```

The PGlite fixture uses the existing temporary verification runtime outside the application; it is not an application dependency. Its runtime path must still exist to repeat that isolated test.

For remaining acceptance, record a signed-in production-mode browser trace for the precise operation showing 600 ms, across cold/warm runs and both roles. Separate proxy, session verification, query time, response transfer and browser paint. Evaluate network/pool latency and deployment location before further code changes. Retain security checks. Consider larger-volume pagination/search indexes only after representative data and execution plans justify them. Dedicated description-worker supervision and large-file delivery benchmarking remain useful operational checks, rather than measured causes of this delay.
