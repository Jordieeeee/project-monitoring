import { describe, expect, it } from "vitest";
import { ADMIN_ROLES, INTERNAL_ROLES, hasAdminRights, isInternalPersonnel, isInternalRole } from "../internal-access";
describe("internal identity boundary", () => {
  it.each(["GM", "ADMIN", "FINANCE"])("allows TWD %s", (role) => expect(isInternalPersonnel({ role, org: { type: "TWD" } })).toBe(true));
  it.each(["SLW_SUBMITTER", "TWD_VIEWER", "UNKNOWN"])("denies historical or unknown role %s", (role) => expect(isInternalPersonnel({ role, org: { type: "TWD" } })).toBe(false));
  it.each(["GM", "ADMIN", "FINANCE"])("denies %s outside TWD", (role) => expect(isInternalPersonnel({ role, org: { type: "SLW" } })).toBe(false));
  it("is Administrator, General Manager and Finance", () => {
    expect([...INTERNAL_ROLES].sort()).toEqual(["ADMIN", "FINANCE", "GM"]);
  });
});
describe("administrator rights", () => {
  it("belong to Administrator and Finance only (TWD, 2026-11-19)", () => {
    expect([...ADMIN_ROLES].sort()).toEqual(["ADMIN", "FINANCE"]);
  });
  it.each(["ADMIN", "FINANCE"])("granted to %s", (role) => expect(hasAdminRights(role)).toBe(true));
  it.each(["GM", "TWD_VIEWER", "SLW_SUBMITTER", "UNKNOWN"])("withheld from %s", (role) => expect(hasAdminRights(role)).toBe(false));
  it("are a subset of the roles that may sign in", () => {
    for (const role of ADMIN_ROLES) expect(isInternalRole(role), role).toBe(true);
  });
});
