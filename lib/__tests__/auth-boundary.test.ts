import { beforeEach, describe, expect, it, vi } from "vitest";
const { session, marker, profile, lookup } = vi.hoisted(() => ({
  session: { user: { id: "user" } as { id: string } | null },
  marker: { value: "" },
  profile: { role: "ADMIN", status: "ACTIVE", org: { type: "TWD" } },
  lookup: vi.fn(),
}));
vi.mock("react", () => ({ cache: (fn: unknown) => fn }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (marker.value ? { value: marker.value } : undefined),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: session.user } }) },
  }),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: lookup } } }));
import { getCurrentUser } from "../auth";
beforeEach(() => {
  vi.clearAllMocks();
  session.user = { id: "user" };
  marker.value = "";
  profile.role = "ADMIN";
  profile.status = "ACTIVE";
  profile.org.type = "TWD";
  lookup.mockResolvedValue(profile);
});
describe("server authorization boundary", () => {
  it.each(["GM", "ADMIN"])("allows active TWD %s", async (role) => {
    profile.role = role;
    expect(await getCurrentUser()).toBe(profile);
  });
  it.each(["SLW_SUBMITTER", "TWD_VIEWER"])(
    "rejects retired %s even with a valid auth session",
    async (role) => {
      profile.role = role;
      await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
    },
  );
  it("rejects wrong organization", async () => {
    profile.org.type = "SLW";
    await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
  });
  it.each(["DEACTIVATED", "PENDING_ACTIVATION"])(
    "rejects %s profiles",
    async (status) => {
      profile.status = status;
      await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
    },
  );
  it("rejects missing profiles", async () => {
    lookup.mockResolvedValue(null);
    await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
  });
  it("rejects absent auth sessions without loading a profile", async () => {
    session.user = null;
    await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
    expect(lookup).not.toHaveBeenCalled();
  });
  it.each([
    ["recovery", "/reset-password"],
    ["invite", "/set-password"],
  ])(
    "confines %s sessions even when invoked from a public password URL",
    async (value, path) => {
      marker.value = value;
      await expect(getCurrentUser()).rejects.toThrow(`REDIRECT:${path}`);
      expect(lookup).not.toHaveBeenCalled();
    },
  );
});
