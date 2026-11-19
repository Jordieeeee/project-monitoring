import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), snapshot: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { $queryRaw: mocks.snapshot } }));
import { getExecutiveDashboard } from "../queries";

const EMPTY = {
	totalProjects: 0, ongoingProjects: 0, completedProjects: 0, totalFiles: 0,
	storageBytes: "0", storedVersions: 0, recentUploads: 0, projects: [], files: [], activity: [],
};
const sql = () => (mocks.snapshot.mock.calls[0][0] as string[]).join("");

beforeEach(() => {
	vi.clearAllMocks();
	mocks.auth.mockResolvedValue({ role: "GM" });
	mocks.snapshot.mockResolvedValue([EMPTY]);
});

describe("executive dashboard snapshot", () => {
	it("reads every figure in a single statement", async () => {
		await getExecutiveDashboard();
		expect(mocks.snapshot).toHaveBeenCalledTimes(1);
	});

	it("counts each file once, from its current successful version, outside trash", async () => {
		await getExecutiveDashboard();
		expect(sql()).toContain('d."currentVersionNo" > 0 AND d."currentMimeType" IS NOT NULL');
		expect(sql()).toContain('p."deletedAt" IS NULL AND d."deletedAt" IS NULL');
		expect(sql()).toContain('v."versionNo" = d."currentVersionNo" AND v.state = \'READY\'');
	});

	it("measures storage as every successful version on disk, and turns the bigint into a number", async () => {
		mocks.snapshot.mockResolvedValue([{ ...EMPTY, storageBytes: "52428800" }]);
		const data = await getExecutiveDashboard();
		expect(sql()).toContain("SUM(\"fileSize\"), 0)::bigint FROM document_versions WHERE state = 'READY'");
		expect(data.storageBytes).toBe(52428800);
	});

	it("leaves sign-in noise out of recent activity", async () => {
		await getExecutiveDashboard();
		expect(sql()).toContain("a.action <> ALL(");
		expect(mocks.snapshot.mock.calls[0]).toContainEqual(expect.arrayContaining(["USER_SIGNED_IN", "USER_SIGN_IN_FAILED"]));
	});

	it.each(["2026-10-11T08:30:00+00:00", "2026-10-11T08:30:00"])("keeps UTC for %s on every listed date", async (at) => {
		mocks.snapshot.mockResolvedValue([{
			...EMPTY,
			projects: [{ id: "p", name: "Main", createdAt: at, createdByName: "A", files: 1 }],
			files: [{ documentId: "d", versionId: "v", versionNo: 1, title: "T", mimeType: "application/pdf", fileSize: 1, uploadedAt: at, uploadedByName: "A", projectId: "p", projectName: "Main" }],
			activity: [{ id: "a", action: "PROJECT_CREATED", entityType: "Project", entityId: "p", createdAt: at, actorName: "A", subject: "Main", projectId: "p" }],
		}]);
		const data = await getExecutiveDashboard();
		const expected = new Date("2026-10-11T08:30:00Z");
		expect(data.projects[0].createdAt).toEqual(expected);
		expect(data.files[0].uploadedAt).toEqual(expected);
		expect(data.activity[0].createdAt).toEqual(expected);
	});

	it("does not touch the database when authentication is refused", async () => {
		mocks.auth.mockRejectedValue(new Error("Unauthorized"));
		await expect(getExecutiveDashboard()).rejects.toThrow("Unauthorized");
		expect(mocks.snapshot).not.toHaveBeenCalled();
	});

	it("returns zeros and empty lists for an empty system", async () => {
		const data = await getExecutiveDashboard();
		expect(data).toMatchObject({ totalProjects: 0, totalFiles: 0, storageBytes: 0, recentUploads: 0, projects: [], files: [], activity: [] });
	});
});
