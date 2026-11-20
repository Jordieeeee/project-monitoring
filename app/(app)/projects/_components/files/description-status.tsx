"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
export function DescriptionStatus({ state }: { state: string }) {
  const router = useRouter();
  const waiting = state === "PENDING" || state === "PROCESSING";
  useEffect(() => {
    if (!waiting) return;
    let attempts=0;
    const timer=setInterval(()=>{
      // A background tab re-rendering the whole page every 5 s helps nobody;
      // those ticks are not counted, so the 12 checks are all ones somebody saw.
      if (document.visibilityState === "hidden") return;
      const editor=document.activeElement?.closest("form[data-track-changes]");
      const unsaved = Array.from(document.querySelectorAll<HTMLTextAreaElement>("form[data-track-changes] textarea")).some(field => field.value !== field.defaultValue);
      if (!editor && !unsaved) router.refresh();
      if(++attempts>=12) clearInterval(timer);
    },5000);
    return ()=>clearInterval(timer);
  }, [waiting, router]);
  return <div className="flex flex-wrap items-center gap-2"><p role="status" className="text-xs text-muted-foreground">{waiting ? "Preparing a description from the file’s text…" : state === "MANUAL" ? "Manual description" : state === "GENERATED" ? "Automatically extracted · review against the original file" : "Automatic description unavailable. Add a manual description."}</p>{waiting && <Button type="button" size="sm" variant="ghost" onClick={()=>router.refresh()}>Refresh status</Button>}</div>;
}
