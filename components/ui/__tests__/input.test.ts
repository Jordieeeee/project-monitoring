import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Input } from "../input";
import { Field } from "@/components/field";
import { SearchInput } from "@/components/search-input";

describe("native form input contracts", () => {
  it("renders a native input with its form attributes and existing design", () => {
    const html = renderToStaticMarkup(createElement(Input, { name: "title", defaultValue: "Site report", required: true, maxLength: 180, className: "mt-2", disabled: true }));
    expect(html).toContain('<input'); expect(html).toContain('name="title"'); expect(html).toContain('value="Site report"');
    expect(html).toContain('required=""'); expect(html).toContain('disabled=""'); expect(html).toContain('maxLength="180"');
    expect(html).toContain('data-slot="input"'); expect(html).toContain('rounded-lg'); expect(html).toContain('mt-2');
  });
  it("preserves labels and accessibility supplied by the existing Field component", () => {
    const html = renderToStaticMarkup(Field({ label: "Project name", htmlFor: "project-name", hint: "Enter a title.", errors: ["A title is required."], children: createElement(Input, { id: "project-name", name: "name", "aria-invalid": true }) }));
    expect(html).toContain('for="project-name"'); expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="project-name-hint project-name-error"');
  });
  it("keeps browser file validation and selection attributes", () => {
    const html = renderToStaticMarkup(createElement(Input, { type: "file", name: "file", accept: ".pdf,.docx", required: true }));
    expect(html).toContain('type="file"'); expect(html).toContain('accept=".pdf,.docx"'); expect(html).not.toContain('value=');
  });
  it.each(["email", "password", "number", "date"])("retains native %s semantics", type => {
    const html = renderToStaticMarkup(createElement(Input, { type, name: "field", autoComplete: "off", "aria-label": "Field" }));
    expect(html).toContain(`type="${type}"`); expect(html).toContain('autoComplete="off"'); expect(html).toContain('aria-label="Field"');
  });
  it.each([undefined, "", "contract"])("initializes controlled URL search for %s", query => {
    const html = renderToStaticMarkup(createElement(SearchInput, { name: "q", query }));
    expect(html).toContain(`value="${query ?? ""}"`); expect(html).toContain('name="q"');
  });
});
