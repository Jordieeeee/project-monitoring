import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormSelect, initialSelectValue } from "../form-select";

const categories = [
  { value: "", label: "All categories" },
  { value: "REPORT", label: "Reports" },
];

describe("styled dropdown form contracts", () => {
  it("keeps the blank filter option instead of automatically choosing a category", () => {
    expect(initialSelectValue(categories, "")).toBe("");
    const html = renderToStaticMarkup(createElement(FormSelect, { name: "category", options: categories, defaultValue: "" }));
    expect(html).toContain('name="category"');
    expect(html).toContain('<option value="" selected="">All categories</option>');
    expect(html).toContain('type="button"');
  });
  it("keeps a required upload placeholder blank until a project is selected", () => {
    const html = renderToStaticMarkup(createElement(FormSelect, {
      name: "projectId", required: true, defaultValue: "",
      options: [{ value: "", label: "Select a project", disabled: true }, { value: "p-1", label: "Project one" }],
    }));
    expect(html).toMatch(/<select[^>]*name="projectId"[^>]*required=""/);
    expect(html).toContain('<option value="" disabled="" selected="">Select a project</option>');
  });
  it("preserves inactive historical owners rather than silently reassigning them", () => {
    const owners = [{ value: "old-owner", label: "Existing owner (inactive)", disabled: true }, { value: "", label: "Unassigned" }];
    expect(initialSelectValue(owners, "old-owner")).toBe("old-owner");
    const html = renderToStaticMarkup(createElement(FormSelect, { name: "responsibleId", options: owners, defaultValue: "old-owner" }));
    expect(html).toContain('<option value="old-owner" disabled="" selected="">Existing owner (inactive)</option>');
  });
  it("uses the first eligible organization and preserves numeric calendar values", () => {
    expect(initialSelectValue([{ value: "disabled", label: "Unavailable", disabled: true }, { value: "twd", label: "TWD" }])).toBe("twd");
    expect(initialSelectValue([{ value: "0", label: "January" }, { value: "1", label: "February" }], 0)).toBe("0");
    expect(initialSelectValue(categories, "unknown")).toBe("");
  });
});
