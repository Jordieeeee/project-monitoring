import { getCurrentUser } from "@/lib/auth";
import { getDocumentDelivery } from "@/lib/server/documents/queries";
import { openStoredFile } from "@/lib/server/documents/storage";
import { StorageIntegrityError } from "@/lib/server/documents/storage-errors";
import { prisma } from "@/lib/prisma";
export const runtime = "nodejs";
const NOT_YET_LOCAL =
  "This historical file has not been moved to the office server yet. Ask the administrator to run the repository copy.";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> },
) {
  const user = await getCurrentUser();
  const { id, versionId } = await params;
  const target = await getDocumentDelivery(id, versionId);
  if (!target)
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  if (target.kind === "not_local")
    return new Response(NOT_YET_LOCAL, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  const version = target.version;
  try {
    const bytes = await openStoredFile(
      version.storageKey,
      version.fileSize,
      version.sha256,
    );
    const search = new URL(request.url).searchParams;
    const download = search.get("download") === "1";
    // The in-app viewer reads Word/Excel/PowerPoint/ZIP bytes itself and asks
    // with ?preview=1. Those still go out as `attachment` (a browser must never
    // try to render them), but the access is a view, and is audited as one.
    const preview = !download && search.get("preview") === "1";
    const inline =
      !download &&
      (version.mimeType === "application/pdf" ||
        version.mimeType.startsWith("image/"));
    const headers = new Headers({
      "Content-Type": version.mimeType,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="document"; filename*=UTF-8''${encodeURIComponent(version.filename).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "sandbox; default-src 'none'; frame-ancestors 'self'",
      "Accept-Ranges": "bytes",
      "Referrer-Policy": "no-referrer",
    });
    const range = request.headers.get("range");
    let start = 0;
    let end = bytes.length - 1;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2]))
        return new Response(null, {
          status: 416,
          headers: {
            "Content-Range": `bytes */${bytes.length}`,
            "Cache-Control": "no-store",
          },
        });
      if (!match[1]) start = Math.max(0, bytes.length - Number(match[2]));
      else {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      }
      if (
        start > end ||
        start >= bytes.length ||
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end)
      )
        return new Response(null, {
          status: 416,
          headers: {
            "Content-Range": `bytes */${bytes.length}`,
            "Cache-Control": "no-store",
          },
        });
      headers.set("Content-Range", `bytes ${start}-${end}/${bytes.length}`);
    }
    headers.set("Content-Length", String(end - start + 1));
    await prisma.activityLog
      .create({
        data: {
          userId: user.id,
          orgId: user.orgId,
          entityType: "Document",
          entityId: id,
          action: inline || preview ? "DOCUMENT_PREVIEWED" : "DOCUMENT_DOWNLOADED",
          details: { projectId: version.document.projectId, versionId },
        },
      })
      .catch((error) =>
        console.error("[documents] access audit unavailable", error),
      );
    // A bounded, verified buffer (20 MiB maximum); range delivery keeps PDF readers usable.
    return new Response(new Uint8Array(bytes.subarray(start, end + 1)), {
      status: range ? 206 : 200,
      headers,
    });
  } catch (error) {
    if (!(error instanceof StorageIntegrityError)) {
      // Unmounted volume, permissions, open-file limit, I/O: the version is not
      // known to be damaged, so its state is left alone and a retry can succeed.
      console.error("[documents] storage unavailable; version state unchanged", { versionId, error });
      return new Response(
        "Document storage is temporarily unavailable. Try again shortly; if this continues, contact the administrator.",
        { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" } },
      );
    }
    console.error("[documents] stored file failed verification", { versionId, error });
    await prisma.documentVersion
      .updateMany({
        where: { id: versionId, state: "READY" },
        data: {
          state: "MISSING",
          failureReason:
            "File absent or integrity check failed. Restore from a verified backup, then run repository reconcile.",
        },
      })
      .catch(() => undefined);
    return new Response(
      "This file is unavailable. Contact the administrator.",
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
