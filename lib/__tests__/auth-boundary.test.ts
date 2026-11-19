import { beforeEach, describe, expect, it, vi } from "vitest";

const { cookie, found, touch } = vi.hoisted(() => ({
	cookie: { value: "" },
	found: vi.fn(),
	touch: vi.fn(),
}));
vi.mock("react", () => ({ cache: (fn: unknown) => fn }));
vi.mock("next/navigation", () => ({
	redirect: (url: string) => {
		throw new Error(`REDIRECT:${url}`);
	},
}));
vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (name: string) => (name === "twd-session" && cookie.value ? { value: cookie.value } : undefined),
	}),
}));
vi.mock("@/lib/prisma", () => ({
	prisma: { userSession: { findUnique: found, updateMany: touch } },
}));

import { currentSession, getCurrentUser } from "../auth";

const TOKEN = "a".repeat(43);
const HOUR = 3600 * 1000;
const user = { id: "user", role: "ADMIN", status: "ACTIVE", org: { type: "TWD" } };
function session(overrides: Record<string, unknown> = {}) {
	const now = Date.now();
	return {
		id: "session",
		userId: "user",
		createdAt: new Date(now - HOUR),
		lastSeenAt: new Date(now - 60_000),
		expiresAt: new Date(now + 24 * HOUR),
		user: { ...user, org: { ...user.org } },
		...overrides,
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	cookie.value = TOKEN;
	found.mockResolvedValue(session());
	touch.mockResolvedValue({ count: 1 });
});

describe("server authorization boundary", () => {
	it.each(["GM", "ADMIN"])("allows an active TWD %s with a live session", async (role) => {
		found.mockResolvedValue(session({ user: { ...user, role, org: { type: "TWD" } } }));
		expect(await getCurrentUser()).toMatchObject({ id: "user", role });
	});

	it("looks the session up by the hash of the cookie, never the cookie itself", async () => {
		await getCurrentUser();
		const where = found.mock.calls[0][0].where;
		expect(where.tokenHash).toMatch(/^[0-9a-f]{64}$/);
		expect(where.tokenHash).not.toBe(TOKEN);
	});

	it.each(["SLW_SUBMITTER", "TWD_VIEWER"])("rejects retired %s even with a live session", async (role) => {
		found.mockResolvedValue(session({ user: { ...user, role, org: { type: "TWD" } } }));
		await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
	});

	it("rejects the wrong organization", async () => {
		found.mockResolvedValue(session({ user: { ...user, org: { type: "SLW" } } }));
		await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
	});

	it.each(["DEACTIVATED", "PENDING_ACTIVATION"])("rejects %s accounts", async (status) => {
		found.mockResolvedValue(session({ user: { ...user, status, org: { type: "TWD" } } }));
		await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
	});

	it("rejects an expired session", async () => {
		found.mockResolvedValue(session({ expiresAt: new Date(Date.now() - 1000) }));
		await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
	});

	it("rejects a session idle for 12 hours", async () => {
		found.mockResolvedValue(session({ lastSeenAt: new Date(Date.now() - 12 * HOUR - 1000) }));
		await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
	});

	it("rejects an unknown session", async () => {
		found.mockResolvedValue(null);
		await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
	});

	it.each([["absent", ""], ["malformed", "not-a-session-token"]])(
		"rejects an %s cookie without touching the database",
		async (_label, value) => {
			cookie.value = value;
			await expect(getCurrentUser()).rejects.toThrow("REDIRECT:/login");
			expect(found).not.toHaveBeenCalled();
		},
	);

	it("refreshes lastSeenAt at most every five minutes", async () => {
		await getCurrentUser();
		expect(touch).not.toHaveBeenCalled();
		found.mockResolvedValue(session({ lastSeenAt: new Date(Date.now() - 6 * 60_000) }));
		await getCurrentUser();
		expect(touch).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "session" } }));
	});

	it("still admits the request if refreshing lastSeenAt fails", async () => {
		found.mockResolvedValue(session({ lastSeenAt: new Date(Date.now() - 6 * 60_000) }));
		touch.mockRejectedValue(new Error("database busy"));
		await expect(getCurrentUser()).resolves.toMatchObject({ id: "user" });
	});

	it("reports no session without redirecting, for public pages", async () => {
		found.mockResolvedValue(null);
		await expect(currentSession()).resolves.toBeNull();
	});
});
