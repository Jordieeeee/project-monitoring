"use client";
import { LinkButton } from "@/components/link-button";
import { Button } from "@/components/ui/button";
export default function WorkspaceError({ retry }: { error: Error & { digest?: string; }; retry: () => void; }) {
  return <div className="mx-auto max-w-xl space-y-4 px-4 py-12">
    <h1 className="text-2xl font-semibold">This page could not be loaded</h1>
    <p role="alert" className="text-sm text-muted-foreground">The service may be temporarily unavailable. Try again, or contact your administrator if the problem continues.</p>
    <div className="flex flex-wrap items-center gap-4">
      <Button onClick={retry}>Try again</Button>
      <LinkButton variant="outline" href="/dashboard">Back to dashboard</LinkButton>
    </div>
  </div>;
}
