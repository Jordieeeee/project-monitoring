# TWD Internal Project and Document Management

Next.js 16.4, React, TypeScript, Prisma/PostgreSQL and Supabase Auth. Active TWD Admin users maintain projects and manage local documents. GM and Admin can upload files, retain versions and edit content-based descriptions. GM retains account management and archive/restore responsibilities. Progress Updates is retired; historical records remain read-only.

The simplified title upload, automatic project association and file-type filters are documented in [the latest implementation report](docs/title-upload-redesign-2026-10-11.md). Type a project title and upload directly; existing metadata and versions are retained.

The current dashboard, automatic descriptions, retirement of Progress Updates and verification results are documented in [the implementation report](docs/document-management-redesign-2026-10-11.md).

Deployment, safe migration, historical file import, backup/recovery and operational limits are documented in [the dedicated PC deployment guide](docs/internal-repository-deployment.md). Historical design notes in `docs/SYSTEM.md` and `CLAUDE.md` are superseded where that guide describes the approved internal workflow.

Use Node.js 22 or later. Install build/development dependencies with `npm ci`, configure the server environment using `.env.example`, and generate Prisma Client through the install script. Apply migrations only to a verified deployment or isolated test database. Local document storage must be outside the checkout and configured with a working local malware scanner.

```bash
npm run dev
npm test
npm run lint
npx tsc --noEmit
npm run build
npm run repository -- --help
```

Stop the development server before installing or updating dependencies, then restart it. A running Next.js process keeps the old framework modules in memory. If it reports `getOrCreateGlobalAsyncLocalStorage is not a function` or missing `.next/dev/server/preview-props.json`, stop all Next.js processes for this checkout, remove or move the generated `.next` directory, and run `npm run dev` again. Do not run development and production builds concurrently in the same checkout.

Production runs on the dedicated PC behind HTTPS. Supabase Auth and the existing PostgreSQL hosting are retained; Internet access remains required for those services. This application cannot silently persist permanent project files onto a browser user's personal folder. See the deployment guide before running production migrations or repository commands with `--apply`.
