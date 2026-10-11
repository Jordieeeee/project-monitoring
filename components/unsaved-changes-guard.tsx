"use client";
import { useEffect } from "react";
import { formSnapshot } from "@/lib/form-snapshot";

/** Protect marked editors during link navigation and browser refresh/close. */
export function UnsavedChangesGuard() {
  useEffect(() => {
    const baselines = new Map<HTMLFormElement, string>();
    const signature = (form: HTMLFormElement) => formSnapshot(new FormData(form));
    const register = () => {
      for(const form of baselines.keys()) if(!form.isConnected) baselines.delete(form);
      document.querySelectorAll<HTMLFormElement>("form[data-track-changes]").forEach(form => {
        if(!baselines.has(form)) baselines.set(form, signature(form));
      });
    };
    const dirty = () => [...baselines].some(([form, initial]) => form.isConnected && signature(form) !== initial);
    const saved = (event: Event) => {
      const form = event.target;
      if(form instanceof HTMLFormElement && baselines.has(form)) baselines.set(form, signature(form));
    };
    const click = (event: MouseEvent) => {
      if(event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a") : null;
      if(!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, location.href);
      if(url.searchParams.get("download") === "1" || (url.pathname === location.pathname && url.search === location.search && url.hash)) return;
      if(dirty() && !window.confirm("You have unsaved changes. Leave this page and discard them?")) {
        event.preventDefault(); event.stopPropagation();
      }
    };
    const unload = (event: BeforeUnloadEvent) => { if(dirty()) event.preventDefault(); };
    register();
    const observer = new MutationObserver(register);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", click, true);
    document.addEventListener("twd:form-saved", saved);
    window.addEventListener("beforeunload", unload);
    return () => { observer.disconnect(); document.removeEventListener("click", click, true); document.removeEventListener("twd:form-saved", saved); window.removeEventListener("beforeunload", unload); };
  }, []);
  return null;
}
