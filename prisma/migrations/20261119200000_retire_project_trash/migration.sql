-- Project trash is retired (2026-11-19, the user's call): Archive is the one
-- place a project goes when it leaves day-to-day work. Every project still in
-- trash is moved into the Archive — nothing is deleted, and its files and
-- history come with it.
--
-- Audited row by row, in this migration, before the state changes (§7.4). The
-- actor is the person who put the project in trash; `details.source` says the
-- move itself was made by this migration, not by them.
--
-- A project that was ONGOING/COMPLETED gets a PROJECT_ARCHIVED entry carrying
-- `status.from`, which is what `unarchiveProject` reads, so Restore puts it
-- back where it was. One already ARCHIVED keeps its earlier PROJECT_ARCHIVED
-- entry untouched and gets PROJECT_RESTORED_FROM_TRASH instead.
--
-- The `deletedAt` / `deletedById` columns stay (nothing sets them any more);
-- dropping them would throw away who trashed what and when.

INSERT INTO "activity_logs" ("id", "userId", "orgId", "entityType", "entityId", "action", "details", "createdAt")
SELECT
	gen_random_uuid()::text,
	p."deletedById",
	u."orgId",
	'Project',
	p."id",
	CASE WHEN p."status" = 'ARCHIVED' THEN 'PROJECT_RESTORED_FROM_TRASH' ELSE 'PROJECT_ARCHIVED' END,
	CASE WHEN p."status" = 'ARCHIVED'
		THEN jsonb_build_object('name', p."name", 'source', 'MIGRATION_RETIRE_PROJECT_TRASH', 'movedFromTrash', true, 'trashedAt', p."deletedAt")
		ELSE jsonb_build_object('name', p."name", 'status', jsonb_build_object('from', p."status"::text, 'to', 'ARCHIVED'), 'source', 'MIGRATION_RETIRE_PROJECT_TRASH', 'movedFromTrash', true, 'trashedAt', p."deletedAt")
	END,
	now()
FROM "projects" p
JOIN "users" u ON u."id" = p."deletedById"
WHERE p."deletedAt" IS NOT NULL;

-- A trashed row with no recorded actor cannot be attributed; refuse rather
-- than move it silently.
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM "projects" WHERE "deletedAt" IS NOT NULL AND "deletedById" IS NULL) THEN
		RAISE EXCEPTION 'A project in trash has no deletedById; resolve it by hand before retiring trash.';
	END IF;
END $$;

UPDATE "projects"
SET "status" = 'ARCHIVED', "deletedAt" = NULL, "deletedById" = NULL, "updatedAt" = now()
WHERE "deletedAt" IS NOT NULL;
