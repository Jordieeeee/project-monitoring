# Input warning and search reset correction

The reported error was a Base UI development warning from `FieldControl`. The shared `Input` wrapped Base UI Input even though the application uses native HTML forms, native browser validation, ordinary labels and React form actions. URL navigation and refreshed record props could change `defaultValue` while the field remained mounted. The library's controller warns on that change, including `undefined` changing to an empty string.

The shared component now renders a native input with the existing classes and forwarded HTML props/ref. It retains required/type validation, accessibility attributes, controlled login/password fields and uncontrolled editable forms. No dependencies, storage settings, database records or authentication logic changed.

Project and document searches now use a controlled `SearchInput`: typing stays local until submission; changed URL searches update the displayed text; form reset restores the applied search. The Documents Reset link also resets the form so an unsubmitted draft clears even when the URL already has no search. Filter remount keys encode project and query fields as a JSON tuple to avoid collisions and reset state between projects.

Validation:

- 424 automated tests, lint and production build with TypeScript checks passed.
- Isolated jsdom reproduced the exact original Base UI warning. The corrected components produced no console warnings/errors through changing defaults and URL searches, typing, form reset, Trash/file-type auto-submission, native refs and required/email validation, failed-action draft recovery and password reveal with retained focus/caret.
- Existing upload form and delete confirmation interaction checks passed.
- Storage self-test passed: private storage, atomic no-overwrite writes, clean-file scanning and EICAR rejection; probe files removed.
- Read-only repository reconciliation found zero unreferenced files and verified the retained READY version was available; no files were deleted.
- Live authenticated browser and physical LAN flows were not exercised. Component interaction tests simulate navigation props and authentication-facing UI; they do not authenticate a real GM/Admin session.
