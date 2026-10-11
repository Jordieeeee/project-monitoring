import { describe, expect, it } from "vitest";
import { isInternalPersonnel } from "../internal-access";
describe("internal identity boundary", () => {
  it.each(["GM", "ADMIN"])("allows TWD %s", (role) => expect(isInternalPersonnel({ role, org: { type: "TWD" } })).toBe(true));
  it.each(["SLW_SUBMITTER", "TWD_VIEWER", "UNKNOWN"])("denies historical or unknown role %s", (role) => expect(isInternalPersonnel({ role, org: { type: "TWD" } })).toBe(false));
  it.each(["GM", "ADMIN"])("denies %s outside TWD", (role) => expect(isInternalPersonnel({ role, org: { type: "SLW" } })).toBe(false));
});
