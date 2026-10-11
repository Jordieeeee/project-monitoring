# Dropdown UI refinement — 11 October 2026

The document Project and Category menus shown in the reference screenshots were native operating-system menus. Styling their closed fields did not control the gray macOS option panels. All 15 select-field locations now use a shared Base UI picker with TWD colors and a canonical native select for form submission.

| Before | After | Why |
| --- | --- | --- |
| Gray platform-controlled option menus | White TWD menus with blue selection, checkmarks and subtle shadows | Keeps the open menu consistent with the application palette |
| Platform-dependent row spacing and indicators | Shared row spacing, right-aligned checkmarks and open-state chevrons | Makes controls easier to recognize across screens |
| Long project/file labels in platform menus | Truncated closed values and wrapping menu labels | Keeps fields compact while exposing full choices in the menu |
| Different popup layouts | Start-aligned, anchor-width menus with viewport bounds and scrollable lists | Handles longer lists and smaller windows |
| Native-only submission and validation | Styled controls backed by native fields, required-field feedback and reset synchronization | Preserves existing form contracts while improving presentation |
| Failed saves restore only native values | ActionForm also synchronizes each styled picker's visible value | Prevents a displayed selection from disagreeing with submitted metadata |

## Coverage

The shared `components/ui/form-select.tsx` replaces the visible native selects in:

- Document repository: upload project, project filter and category filter.
- Document upload and document details: document category.
- Progress update list: project filter.
- Supporting documents: available document version.
- Project overview and milestones: three responsible-personnel selectors.
- Calendar: month and year.
- Account invitation: role and organization.
- Account actions: role change.

The searchable barangay/location picker retains its filtering and historical-location behavior, with matching row spacing, selected states, shadows and right-aligned checks. The account menu retains its actions and adds a clear open-state border and chevron. Existing appearance modes use the application's color tokens.

## Form and interaction behavior

`FormSelect` submits its real native select, rather than duplicating a named hidden field. Blank filters, required placeholders, explicit historical selections and numeric calendar values retain their existing defaults. Controlled callers receive an actual select change event. The native field is outside keyboard navigation; the visible trigger retains its label, required state, error description and focus target.

Fieldsets still govern native submission. The picker observes ancestor fieldset disabling, closes an open portal when saving starts, and blocks changes while disabled. Form resets synchronize the visible label. ActionForm's existing failed-save recovery restores both the canonical field and its picker. Required-field validation focuses the visible control and shows an associated error message.

The implementation uses the already-installed Base UI package. It adds no project dependencies, database changes, storage changes or permission changes. Obsolete native-select wrappers and their platform-indicator CSS were removed.

## Verification

- Full automated suite: 440 tests across 31 files passed, including four new form-contract tests.
- ESLint, production build and build-time TypeScript checks passed.
- Isolated DOM interaction checks passed for mouse selection/FormData, form reset, restored values, disabled fieldsets with an open menu, required validation, controlled change handlers, Escape, keyboard navigation, outside dismissal and an actual failed ActionForm submission.
- Compiled CSS contains the bounded list-height rules and open-state chevron styles.

The DOM checks used a temporary external test runtime and synthetic fixtures, without accessing the running application or database. Signed-in browser appearance, actual viewport positioning, touch behavior and screen-reader acceptance remain unverified in this session. The isolated tests establish form behavior; they do not establish pixel-level rendering.
