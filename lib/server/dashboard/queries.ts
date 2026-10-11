import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { FILE_TYPES } from "@/lib/documents";

/** Logical documents with at least one successful version; failed attempts and trash are excluded. */
export const STORED_DOCUMENT_WHERE = { project: { deletedAt: null }, deletedAt: null, currentVersionNo: { gt: 0 }, currentMimeType: { not: null } };

type RecentUpload = {
  id: string;
  documentId: string;
  versionNo: number;
  uploadedAt: Date;
  uploadedByName: string;
  title: string;
  mimeType: string;
  projectId: string;
  projectName: string;
};
type DashboardSnapshot = {
  totalProjects: number;
  mimeCounts: Record<string, number>;
  recent: (Omit<RecentUpload, "uploadedAt"> & { uploadedAt: string })[];
};

export async function getDocumentDashboard() {
  await getCurrentUser();
  // One SELECT has one PostgreSQL snapshot. Counts and recent uploads stay
  // consistent without four serialized reads and transaction round trips.
  const [snapshot] = await prisma.$queryRaw<DashboardSnapshot[]>`
    WITH stored AS MATERIALIZED (
      SELECT d.id, d."projectId", d.title, d."currentVersionNo", d."currentMimeType"
      FROM documents d JOIN projects p ON p.id=d."projectId"
      WHERE p."deletedAt" IS NULL AND d."deletedAt" IS NULL
        AND d."currentVersionNo">0 AND d."currentMimeType" IS NOT NULL
    ), mime_totals AS (
      SELECT "currentMimeType", COUNT(*)::integer AS count
      FROM stored GROUP BY "currentMimeType"
    ), recent_uploads AS (
      SELECT v.id, v."documentId", v."versionNo", v."uploadedAt",
             u.name AS "uploadedByName", d.title, v."mimeType",
             p.id AS "projectId", p.name AS "projectName"
      FROM documents d JOIN document_versions v
        ON v."documentId"=d.id AND v."versionNo"=d."currentVersionNo" AND v.state='READY'
      JOIN projects p ON p.id=d."projectId" JOIN users u ON u.id=v."uploadedById"
      WHERE p."deletedAt" IS NULL AND d."deletedAt" IS NULL AND d."currentVersionNo">0
      ORDER BY v."uploadedAt" DESC,v.id DESC LIMIT 6
    )
    SELECT (SELECT COUNT(*)::integer FROM projects WHERE "deletedAt" IS NULL) AS "totalProjects",
           COALESCE((SELECT jsonb_object_agg("currentMimeType", count) FROM mime_totals), '{}'::jsonb) AS "mimeCounts",
           COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r."uploadedAt" DESC,r.id DESC)
                     FROM recent_uploads r), '[]'::jsonb) AS recent
  `;
  const totalDocuments = Object.values(snapshot.mimeCounts).reduce((sum, count) => sum + count, 0);
  const fileTypes = Object.entries(FILE_TYPES).map(([key, type]) => ({
    key, label: type.label,
    count: type.mimes.reduce((sum, mime) => sum + (snapshot.mimeCounts[mime] ?? 0), 0),
  }));
  // Prisma DateTime columns hold UTC without a timezone. JSON serialization
  // omits the suffix, so supply it explicitly rather than using the PC's zone.
  const recent: RecentUpload[] = snapshot.recent.map(row => ({
    ...row,
    uploadedAt: new Date(/(?:Z|[+-]\d{2}:\d{2})$/i.test(row.uploadedAt) ? row.uploadedAt : `${row.uploadedAt}Z`),
  }));
  return { totalProjects: snapshot.totalProjects, totalDocuments, fileTypes, recent };
}
