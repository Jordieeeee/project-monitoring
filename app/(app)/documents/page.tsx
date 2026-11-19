import { redirect } from "next/navigation";

/** Documents was merged into Projects (2026-11-19); old bookmarks land there. */
export default function DocumentsPage() {
	redirect("/projects");
}
