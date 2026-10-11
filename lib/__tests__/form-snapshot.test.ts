import { describe, expect, it } from "vitest";
import { formSnapshot } from "../form-snapshot";
describe("unsaved edit snapshots", () => {
  it("does not falsely flag empty file inputs or refreshed operation tokens as edits", () => {
    const first = new FormData(); first.set("title", "Plan"); first.set("file", new File([], "", { lastModified: 1 })); first.set("operationId", "a");
    const second = new FormData(); second.set("title", "Plan"); second.set("file", new File([], "", { lastModified: 2 })); second.set("operationId", "b");
    expect(formSnapshot(first)).toBe(formSnapshot(second));
  });
  it("detects custom location, date, baseline and selected-file edits", () => {
    for(const key of ["location", "startDate", "targetCompletionDate", "baseline"]) {
      const first = new FormData(); first.set(key, "original");
      const second = new FormData(); second.set(key, "changed");
      expect(formSnapshot(first)).not.toBe(formSnapshot(second));
    }
    const first = new FormData(); first.set("file", new File(["a"], "report.pdf", { lastModified: 1 }));
    const second = new FormData(); second.set("file", new File(["b"], "report.pdf", { lastModified: 2 }));
    expect(formSnapshot(first)).not.toBe(formSnapshot(second));
  });
});
