export const PROJECT_SECTIONS = [
  { value: "overview", label: "Overview" },
  { value: "activity", label: "Activity" },
] as const;
export type ProjectSection = (typeof PROJECT_SECTIONS)[number]["value"];
export function readQuery(query: Record<string, unknown>): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(query).map(([key, value]) => [key, typeof value === "string" ? value : Array.isArray(value) && typeof value[0] === "string" ? value[0] : undefined]));
}
export function projectSection(value?: string): ProjectSection {
  return PROJECT_SECTIONS.find((section) => section.value === value)?.value ?? "overview";
}
export function projectHref(id: string, section: ProjectSection = "overview") {
  return `/projects/${encodeURIComponent(id)}?tab=${section}`;
}
export function pageNumber(value?: string | number): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(1, Math.min(10000, Math.floor(number))) : 1;
}
export function mainLinkActive(href: string, pathname: string, search: string): boolean {
  const [path, query] = href.split("?");
  if(pathname !== path && !pathname.startsWith(`${path}/`)) return false;
  const params = new URLSearchParams(search);
  if(query) return [...new URLSearchParams(query)].every(([key, value]) => params.get(key) === value);
  // The archive is a tab of Projects, not a destination of its own, so the
  // Projects link stays lit on it (it used to go dark for a sibling link).
  return true;
}
