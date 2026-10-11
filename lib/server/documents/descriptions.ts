import "server-only";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { processDescriptionQueue } from "./description-processing.mjs";
import { openStoredFile } from "./storage";
let processing = false;
/** A durable worker is also available for unattended recovery; web reads kick a small queued batch. */
export function scheduleDescriptions() {
  try { after(async () => {
    if (processing) return;
    processing = true;
    try {
      const count = await processDescriptionQueue(prisma, { limit: 2, loadBytes: (version: { storageKey: string; fileSize: number; sha256: string | null }) => openStoredFile(version.storageKey, version.fileSize, version.sha256) });
      if (count) { revalidatePath("/documents", "layout"); revalidatePath("/projects", "layout"); }
    } catch { console.error("[descriptions] worker unavailable; durable jobs retained for recovery"); }
    finally { processing = false; }
  }); } catch { console.error("[descriptions] scheduling unavailable; job retained for the operator worker"); }
}
