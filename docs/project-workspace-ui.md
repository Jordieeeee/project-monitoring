# Current project and document workspace

The approved document-management redesign supersedes the earlier progress-based workspace. See [the document-management report](document-management-redesign-2026-10-11.md) and [the title upload and file-type redesign](title-upload-redesign-2026-10-11.md).

Admin and GM share Dashboard, Projects, Documents and Project Archive navigation in the existing white sidebar/mobile drawer. Account settings and account management remain under Administration. Both roles retain account and archive/restore responsibilities; Admin alone edits existing project details and handles document title/trash/restore. Both roles can create a project automatically while uploading. The manual Create project button, registration page and creation action have been removed; uploads are the only application workflow for new projects. Both upload, replace, edit descriptions, preview and download project documents.

Projects have three bookmarkable tabs: Overview, Documents and Activity History. Overview retains project information, description, responsible personnel, milestones and Admin completion/reopening. Documents organizes uploads, file-type filtering, search and version history. Activity History retains project/document actions and original historical events; Retained historical records opens read-only original reports/review decisions/evidence.

The dashboard shows Total Projects, Total Documents, Recent Uploads and Documents by File Type. It uses real database records; versions count once. Failed-only attempts and trash are excluded from stored-document totals. The configured legacy attachment records remain separate until an explicitly planned repository import.

To upload a report file: Documents → Upload document → enter Project Title and Document Title → choose the file → Upload document. There is no project picker or category field. Exact title identity uses canonical Unicode, case and whitespace; similar titles are not merged. A new project appears only when its document upload transaction succeeds. New project location, contractor, budget and dates remain unset until an Admin supplies verified details. The Projects page shows creation date, current available document count and creator.

Uploading from an existing project’s Documents tab fixes the project title to that record. This also safely resolves historical duplicate names without merging them. Archived projects require restoration before upload. Leave Description blank for local extraction, or supply a verified description; review generated content in Details & versions. Replacement files retain old versions and receive their own descriptions.

Repository filters are Search, File Type, Search, Reset and Admin Trash. Changing File Type or Trash submits through client-side navigation; search and filter share one request. Reset clears search, type, trash and pagination while retaining a project workspace context. Dashboard format counts use the current READY version; replacement attempts and old versions cannot inflate counts. Historical attachments remain separately accessible in their project; they are not included in the repository file-type filter.

The existing palette, responsive navigation, Base UI dropdowns, pending/error/empty states, unsaved-change handling and authorization boundaries remain. Progress Updates, planned percentages, publication prerequisites and progress-only analytics/routes are removed.

Run `npm test`, `npm run lint` and `npm run build` for normal checks. Do not run the remaining opt-in fixture-writing integration suite against the historical deployment database. The latest report distinguishes isolated verification from physical LAN/browser and production acceptance still required.

Admin project rows now include **Delete** with confirmation. **Projects → Project Trash** allows recovery without losing documents or history. Deleted projects and their files are excluded from ordinary discovery and protected delivery until restored. See [recoverable deletion](project-trash-2026-10-11.md).
