import { beforeEach, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";

const mocks = vi.hoisted(() => ({
	cards: vi.fn(),
	list: vi.fn(),
	auth: vi.fn(),
	redirect: vi.fn((to: string) => { throw new Error(`REDIRECT:${to}`); }),
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.auth }));
vi.mock("next/navigation", async (actual) => ({ ...(await actual<typeof import("next/navigation")>()), redirect: mocks.redirect }));
vi.mock("../queries", () => ({
	listProjectCards: mocks.cards,
	listProjects: mocks.list,
	PROJECT_FILTERS: { current: "Current", ARCHIVED: "Archived", all: "All projects" },
	PROJECT_SORTS: { updated: { label: "Last updated" } },
	PROJECTS_PER_PAGE: 12,
}));
vi.mock("../panel", () => ({ loadProjectPanel: vi.fn() }));
vi.mock("../trash-actions", () => ({ deleteProject: vi.fn(), restoreDeletedProject: vi.fn() }));
vi.mock("@/lib/server/documents/actions", () => ({ manageDocument: vi.fn() }));

import ProjectsPage from "@/app/(app)/projects/page";
import { DeleteProjectDialog } from "@/app/(app)/projects/_components/delete-project-dialog";
import { RestoreDeletedProject } from "@/app/(app)/projects/_components/restore-deleted-project";

type Node = ReactElement<Record<string, unknown>>;
/** Walks the element tree, rendering nested async server components (the trash view is one). */
async function elements(value: unknown): Promise<Node[]> {
	if (Array.isArray(value)) return (await Promise.all(value.map(elements))).flat();
	if (!isValidElement<Record<string, unknown>>(value)) return [];
	const type = value.type as unknown;
	if (typeof type === "function" && type.constructor.name === "AsyncFunction") {
		return [value, ...(await elements(await (type as (props: unknown) => Promise<unknown>)(value.props)))];
	}
	return [value, ...(await Promise.all(Object.values(value.props).map(elements))).flat()];
}
const render = async (query: Record<string, string> = {}) => elements(await ProjectsPage({ searchParams: Promise.resolve(query) }));

const card = { id: "p", name: "Water lines", description: null, status: "ONGOING", createdAt: new Date(), createdByName: "Admin", files: 1, lastUpdated: new Date() };
const listing = (role: string, projects = [card]) => ({ user: { role }, projects, total: projects.length, page: 1, pages: 1, sort: "updated", filter: "current" });

beforeEach(() => {
	vi.clearAllMocks();
	mocks.cards.mockResolvedValue(listing("ADMIN"));
	mocks.auth.mockResolvedValue({ role: "ADMIN" });
	mocks.list.mockResolvedValue({ user: { role: "ADMIN" }, projects: [{ id: "p", name: "Water lines", _count: { documents: 1 } }] });
});

it.each(["ADMIN", "GM"])("offers New project to %s, and no longer routes creation through an upload form", async (role) => {
	mocks.cards.mockResolvedValue(listing(role));
	const nodes = await render();
	expect(nodes.some((node) => node.props.href === "/projects/new")).toBe(true);
	expect(nodes.some((node) => node.props.href === "/documents?upload=1")).toBe(false);
});

it("opens a project in the drawer from its card, keeping the reader on Projects", async () => {
	const nodes = await render();
	expect(nodes.some((node) => node.props.href === "/projects?project=p")).toBe(true);
	expect(nodes.some((node) => node.props.href === "/projects/p")).toBe(false);
});

it("keeps Move to trash off the list for Admin, who reaches Trash from the header", async () => {
	const nodes = await render();
	expect(nodes.some((node) => node.type === DeleteProjectDialog)).toBe(false);
	expect(nodes.some((node) => node.props.href === "/projects?trash=1")).toBe(true);
});

it("does not present Trash to GM, even when asked for it", async () => {
	mocks.cards.mockResolvedValue(listing("GM"));
	mocks.auth.mockResolvedValue({ role: "GM" });
	expect((await render()).some((node) => node.props.href === "/projects?trash=1")).toBe(false);
	// Sent back to Projects rather than told an untrue "Trash is empty", and nothing is queried.
	await expect(render({ trash: "1" })).rejects.toThrow("REDIRECT:/projects");
	expect(mocks.list).not.toHaveBeenCalled();
});

it("offers restore in Trash, without links into the trashed project", async () => {
	const nodes = await render({ trash: "1" });
	expect(nodes.some((node) => node.type === RestoreDeletedProject)).toBe(true);
	expect(nodes.some((node) => node.type === DeleteProjectDialog || node.props.href === "/projects/p" || node.props.href === "/projects?project=p")).toBe(false);
});

it("keeps Trash and New project reachable when there are no projects at all", async () => {
	mocks.cards.mockResolvedValue(listing("ADMIN", []));
	const nodes = await render();
	expect(nodes.some((node) => node.props.href === "/projects?trash=1")).toBe(true);
	expect(nodes.filter((node) => node.props.href === "/projects/new").length).toBeGreaterThanOrEqual(2);
});
