import "server-only";
import type { Prisma } from "@prisma/client";
export class ProjectUnavailableError extends Error {}
/** Every project mutation locks the same row: progress, evidence and lifecycle cannot race. */
export async function lockProject(
  tx: Prisma.TransactionClient,
  id: string,
  options: { allowDeleted?: boolean } = {},
): Promise<void> {
  const rows = await tx.$queryRaw<
    Array<{ id: string; deletedAt: Date | null }>
  >`SELECT id, "deletedAt" FROM projects WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw new ProjectUnavailableError("Project not found. Reload the project list.");
  if (rows[0].deletedAt && !options.allowDeleted)
    throw new ProjectUnavailableError("This project is in Project Trash. An Admin must restore it before continuing.");
}
