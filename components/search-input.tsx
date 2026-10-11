"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";

/** URL navigation updates the applied search; typing stays local until submission. */
export function SearchInput({ query, ...props }: Omit<ComponentProps<typeof Input>, "value" | "defaultValue" | "onChange" | "ref"> & { query?: string }) {
  const applied = query ?? "";
  const [seenQuery, setSeenQuery] = useState(applied);
  const [draft, setDraft] = useState(applied);
  const input = useRef<HTMLInputElement>(null);
  if (applied !== seenQuery) {
    setSeenQuery(applied);
    setDraft(applied);
  }
  useEffect(() => {
    const form = input.current?.form;
    const reset = () => setDraft(applied);
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [applied]);
  return <Input {...props} ref={input} value={draft} onChange={event => setDraft(event.currentTarget.value)} />;
}
