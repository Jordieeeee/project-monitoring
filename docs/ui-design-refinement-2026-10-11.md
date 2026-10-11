# TWD Admin visual refinement — 11 October 2026

The latest TWD Admin screenshot is the visual reference. Its white sidebar overrides the older blue-gray `sidebar` value in the source palette. Existing project monitoring, publication, repository, account, archive and authentication workflows are retained.

## Source and review

Colors were checked against `/Users/dan/TWD-ADMIN/client/src/utils/palette.js` and shared control styles in that application's `client/src/index.css`. Neither source application file was modified. Installed Next.js 16.4 CSS and Link documentation was reviewed before implementation.

| Before | After | Why |
| --- | --- | --- |
| Blue-gray sidebar | White sidebar, pale blue group bands and solid blue selected page | Follow the latest screenshot |
| Plain section labels | Icon, uppercase label and blue left border | Match the reference's navigation hierarchy without adding unnecessary expandable groups |
| Small brand mark and title | 40px seal and larger title, retaining the shared 80px header height | Improve brand hierarchy and keep header alignment |
| Text-only preview, download, reset and pagination actions | Shared bordered action treatments | Make the available actions recognizable |
| Transparent ghost actions and unbordered destructive controls | White or pale blue bordered actions and red bordered destructive actions | Establish consistent hierarchy and feedback |
| Uneven input and selector sizes | Shared white fields, chevrons, 44px touch and 40px desktop default heights | Align controls and support touch input |
| Account glyph alone | Bordered account trigger with chevron and clearly separated account actions | Make the dropdown discoverable |
| Popovers with uneven viewport constraints | Portalled account/date/location/select surfaces with width/height limits | Avoid clipping in narrow or short viewports |
| Dark project section pills | Blue selected section and white bordered alternatives | Extend the TWD control language to the project workspace |

Light colors remain source tokens: page `#E8F1F8`, surface/sidebar `#FFFFFF`, primary `#1A4F8B`, primary hover `#153F6F`, heading `#0D2E5C`, accent `#4A90C4`, muted icon blue `#6B8CAE`, selected surface `#EAF2FB`, border `#D4E3F0`, danger `#C0392B`. Existing readability choices use the source primary blue for small secondary text and source accent for input borders. Dark appearance remains available rather than forcing light surfaces into a dark theme.

## Implementation details

Buttons retain real submit/button semantics, loading labels, disabled states, confirmations and keyboard focus. File actions use native anchors styled through `AnchorButton`; they keep their protected route handlers and do not prefetch file bytes. Record titles remain normal navigation links.

Native selectors share `components/ui/native-select.tsx`. Names, required/default values, controlled values, options and change handlers are preserved. Their popup chrome remains platform-managed, including keyboard navigation and touch pickers; operating systems can override option appearance. The decorative chevron does not add another focus target. Forced-colors mode restores the native indicator.

Custom dropdowns continue using the installed Base UI components for portals, collision handling, focus and dismissal. Account and date surfaces now have available-height limits and scrolling; the location picker retains filtering and historical locations. The shared select primitive has an aligned bordered surface, readable wrapping options, highlighted/selected feedback and viewport limits. Small navigation groups remain visible; the existing mobile drawer is retained.

## Modified UI files

| Area | Files |
| --- | --- |
| Tokens and shared controls | `app/globals.css`, `components/ui/button.tsx`, `components/ui/input.tsx`, `components/ui/select.tsx`, new `components/ui/native-select.tsx`, `components/link-button.tsx` |
| Shell and accounts | `app/(app)/layout.tsx`, `_components/main-nav.tsx`, `_components/account-menu.tsx`, `account/page.tsx`, `users/_components/native-select.tsx`, `error.tsx` |
| Dashboard | `app/(app)/dashboard/page.tsx`, `dashboard/_components/period-table.tsx` |
| Project workspace | `app/(app)/projects/[id]/page.tsx`, `projects/_components/internal-project-panel.tsx`, `date-field.tsx`, `location-select.tsx`, `workspace-nav.tsx`, `project-history.tsx`, `progress-records.tsx` |
| Progress entry | `app/(app)/reports/page.tsx`, `reports/_components/period-chooser.tsx` |
| Documents and evidence | `app/(app)/documents/[id]/page.tsx`, `documents/_components/document-repository.tsx`, `upload-form.tsx`, `components/document-evidence.tsx`, `components/attachment-list.tsx` |
| Documentation | `docs/project-workspace-ui.md`, this report |

No dependency installation, database migration, production configuration change or file migration was performed for this visual refinement.

## Verification

- `npm test`: 436 tests across 30 files passed.
- `npm run lint`: passed after final UI edits.
- `npx tsc --noEmit`: passed; final production build also completed TypeScript checking.
- `npm run build`: passed after final UI edits; all 21 static pages generated and dynamic routes compiled.
- Generated production CSS checks: white sidebar, source primary/page tokens, native-select indicator and viewport-limited popup styles present.
- `git diff --check`: passed.

These checks confirm source/build consistency and existing regression behavior. They do not establish pixel-perfect visual acceptance or live keyboard/pointer behavior. Signed-in browser inspection was not performed because the earlier browser-access restriction remains in effect. Desktop/tablet/mobile screenshots, dropdown edge positioning, outside/Escape dismissal, focus return, and real upload/download acceptance therefore remain unverified in the running application.
