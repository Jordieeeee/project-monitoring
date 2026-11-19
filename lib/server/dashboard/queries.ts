import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/** Logical files with at least one successful version; failed attempts and trash are excluded. */
export const STORED_DOCUMENT_WHERE = { project: { deletedAt: null }, deletedAt: null, currentVersionNo: { gt: 0 }, currentMimeType: { not: null } };

export const RECENT_DAYS = 7;
export const LIST_LIMIT = 6;
/** Sign-in noise is not "activity" an executive summary should lead with. */
export const QUIET_ACTIONS = ["USER_SIGNED_IN", "USER_SIGN_IN_FAILED", "USER_SIGNED_OUT", "DOCUMENT_DESCRIPTION_GENERATED", "DOCUMENT_DESCRIPTION_UNAVAILABLE"];

export type DashboardProject = { id: string; name: string; createdAt: Date; createdByName: string; files: number };
export type DashboardFile = { documentId: string; versionId: string; versionNo: number; title: string; mimeType: string; fileSize: number; uploadedAt: Date; uploadedByName: string; projectId: string; projectName: string };
export type DashboardActivity = { id: string; action: string; entityType: string; entityId: string; createdAt: Date; actorName: string; subject: string | null; projectId: string | null };

type Json<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] };
type Snapshot = {
	totalProjects: number;
	ongoingProjects: number;
	completedProjects: number;
	totalFiles: number;
	storageBytes: string | number;
	storedVersions: number;
	recentUploads: number;
	projects: Json<DashboardProject>[];
	files: Json<DashboardFile>[];
	activity: Json<DashboardActivity>[];
};

// PostgreSQL timestamps without zone come back without a suffix; they are UTC.
function utc(value: string): Date {
	return new Date(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`);
}

/**
 * THE EXECUTIVE SUMMARY (2026-11-19), read in ONE statement so every figure on
 * the screen comes from one PostgreSQL snapshot and the cards can never
 * disagree with the lists under them.
 *
 *  - Total files counts each file once, however many versions it has.
 *  - Storage used is what is actually on disk: every successful version,
 *    including earlier versions and files in trash, because none is deleted.
 *  - Recent uploads counts successful versions (new files and replacements)
 *    in the last 7 days.
 */
export async function getExecutiveDashboard() {
	await getCurrentUser();
	const [snapshot] = await prisma.$queryRaw<Snapshot[]>`
		WITH stored AS MATERIALIZED (
			SELECT d.id, d."projectId"
			FROM documents d JOIN projects p ON p.id = d."projectId"
			WHERE p."deletedAt" IS NULL AND d."deletedAt" IS NULL
			  AND d."currentVersionNo" > 0 AND d."currentMimeType" IS NOT NULL
		), recent_projects AS (
			SELECT p.id, p.name, p."createdAt", u.name AS "createdByName",
			       (SELECT COUNT(*)::integer FROM stored s WHERE s."projectId" = p.id) AS files
			FROM projects p JOIN users u ON u.id = p."createdById"
			WHERE p."deletedAt" IS NULL
			ORDER BY p."createdAt" DESC, p.id LIMIT ${LIST_LIMIT}
		), latest_files AS (
			SELECT d.id AS "documentId", v.id AS "versionId", v."versionNo", d.title, v."mimeType", v."fileSize",
			       v."uploadedAt", u.name AS "uploadedByName", p.id AS "projectId", p.name AS "projectName"
			FROM documents d
			JOIN document_versions v ON v."documentId" = d.id AND v."versionNo" = d."currentVersionNo" AND v.state = 'READY'
			JOIN projects p ON p.id = d."projectId" JOIN users u ON u.id = v."uploadedById"
			WHERE p."deletedAt" IS NULL AND d."deletedAt" IS NULL AND d."currentVersionNo" > 0
			ORDER BY v."uploadedAt" DESC, v.id DESC LIMIT ${LIST_LIMIT}
		), recent_activity AS (
			SELECT a.id, a.action, a."entityType", a."entityId", a."createdAt", u.name AS "actorName",
			       COALESCE(a.details->>'name', a.details->>'title', a.details->>'filename', a.details->'after'->>'title') AS subject,
			       COALESCE(a.details->>'projectId', CASE WHEN a."entityType" = 'Project' THEN a."entityId" END) AS "projectId"
			FROM activity_logs a JOIN users u ON u.id = a."userId"
			WHERE a.action <> ALL(${QUIET_ACTIONS}::text[])
			ORDER BY a."createdAt" DESC, a.id DESC LIMIT 8
		)
		SELECT
			(SELECT COUNT(*)::integer FROM projects WHERE "deletedAt" IS NULL) AS "totalProjects",
			(SELECT COUNT(*)::integer FROM projects WHERE "deletedAt" IS NULL AND status = 'ONGOING') AS "ongoingProjects",
			(SELECT COUNT(*)::integer FROM projects WHERE "deletedAt" IS NULL AND status = 'COMPLETED') AS "completedProjects",
			(SELECT COUNT(*)::integer FROM stored) AS "totalFiles",
			(SELECT COALESCE(SUM("fileSize"), 0)::bigint FROM document_versions WHERE state = 'READY') AS "storageBytes",
			(SELECT COUNT(*)::integer FROM document_versions WHERE state = 'READY') AS "storedVersions",
			(SELECT COUNT(*)::integer FROM document_versions v JOIN documents d ON d.id = v."documentId" JOIN projects p ON p.id = d."projectId"
			  WHERE v.state = 'READY' AND d."deletedAt" IS NULL AND p."deletedAt" IS NULL
			    AND v."uploadedAt" >= now() - make_interval(days => ${RECENT_DAYS}::integer)) AS "recentUploads",
			COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r."createdAt" DESC, r.id) FROM recent_projects r), '[]'::jsonb) AS projects,
			COALESCE((SELECT jsonb_agg(to_jsonb(f) ORDER BY f."uploadedAt" DESC, f."versionId" DESC) FROM latest_files f), '[]'::jsonb) AS files,
			COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x."createdAt" DESC, x.id DESC) FROM recent_activity x), '[]'::jsonb) AS activity
	`;
	return {
		totalProjects: snapshot.totalProjects,
		ongoingProjects: snapshot.ongoingProjects,
		completedProjects: snapshot.completedProjects,
		totalFiles: snapshot.totalFiles,
		storageBytes: Number(snapshot.storageBytes),
		storedVersions: snapshot.storedVersions,
		recentUploads: snapshot.recentUploads,
		projects: snapshot.projects.map((row): DashboardProject => ({ ...row, createdAt: utc(row.createdAt) })),
		files: snapshot.files.map((row): DashboardFile => ({ ...row, uploadedAt: utc(row.uploadedAt) })),
		activity: snapshot.activity.map((row): DashboardActivity => ({ ...row, createdAt: utc(row.createdAt) })),
	};
}
