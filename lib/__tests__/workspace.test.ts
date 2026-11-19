import { describe, expect, it } from "vitest";
import { mainLinkActive, pageNumber, projectHref, projectSection, readQuery } from "../workspace";
describe("project workspace navigation and official data boundaries", () => {
  it("keeps Projects selected on its archive tab and preserves detail selection", () => {
    expect(mainLinkActive("/projects", "/projects", "status=ARCHIVED")).toBe(true);
    expect(mainLinkActive("/projects?status=ARCHIVED", "/projects", "q=pipe&status=ARCHIVED")).toBe(true);
    expect(mainLinkActive("/projects?status=ARCHIVED", "/projects", "status=COMPLETED")).toBe(false);
    expect(mainLinkActive("/projects", "/projects/id", "tab=documents")).toBe(true);
    expect(mainLinkActive("/projects", "/projects-other", "")).toBe(false);
  });
  it("handles malformed pagination and repeated URL parameters", () => {
    for(const value of [undefined, "NaN", "Infinity", -50, 0]) expect(pageNumber(value)).toBe(1);
    expect(pageNumber("100001")).toBe(10000);
    expect(pageNumber("2.9")).toBe(2);
    expect(readQuery({ q: ["pipe", "second"], page: "2", invalid: { value: "bad" } })).toEqual({ q: "pipe", page: "2", invalid: undefined });
  });
  it("whitelists workspace sections and encodes IDs in links", () => {
    expect(projectSection("activity")).toBe("activity");
    // Files moved to the project drawer (2026-11-19); an old ?tab=documents link lands on Overview.
    expect(projectSection("documents")).toBe("overview");
    expect(projectSection("unexpected")).toBe("overview");
    expect(projectHref("a/b", "activity")).toBe("/projects/a%2Fb?tab=activity");
  });
});
