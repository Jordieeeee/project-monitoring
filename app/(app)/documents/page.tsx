import { readQuery } from "@/lib/workspace";
import { PageShell } from "../_components/page-shell";
import { DocumentRepository, type DocumentQuery } from "./_components/document-repository";
export const metadata = { title: "Documents" };
export default async function DocumentsPage({ searchParams }: { searchParams: Promise<DocumentQuery>; }) {
  return <PageShell>
    <DocumentRepository query={readQuery(await searchParams)} />
  </PageShell>;
}
