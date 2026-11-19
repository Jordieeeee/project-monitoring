import { beforeEach, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";

const mocks = vi.hoisted(() => ({
	cards: vi.fn(),
	redirect: vi.fn((to: string) => { throw new Error(`REDIRECT:${to}`); }),
}));
vi.mock("next/navigation", async (actual) => ({ ...(await actual<typeof import("next/navigation")>()), redirect: mocks.redirect }));
vi.mock("../queries", () => ({
	listProjectCards: mocks.cards,
	PROJECT_FILTERS: { current: "Current", ARCHIVED: "Archived", all: "All projects" },
	PROJECTS_PER_PAGE: 12,
}));
vi.mock("../panel", () => ({ loadProjectPanel: vi.fn() }));
vi.mock("../actions", () => ({ archiveProject: vi.fn(), unarchiveProject: vi.fn() }));
vi.mock("@/lib/server/documents/actions", () => ({ manageDocument: vi.fn() }));

import ProjectsPage from "@/app/(app)/projects/page";
import { ProjectCard } from "@/app/(app)/projects/_components/project-card";

type Node = ReactElement<Record<string, unknown>>;
/** Walks the element tree, rendering nested async server components. */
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
const listing = (role: string, projects = [card], filter = "current") => ({ user: { role }, projects, total: projects.length, page: 1, pages: 1, filter, range: null });

beforeEach(() => {
	vi.clearAllMocks();
	mocks.cards.mockResolvedValue(listing("ADMIN"));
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

it("has no project trash: the header leads to the Archive, and old Trash links land there", async () => {
	const nodes = await render();
	expect(nodes.some((node) => node.props.href === "/projects?filter=ARCHIVED")).toBe(true);
	expect(nodes.some((node) => typeof node.props.href === "string" && node.props.href.includes("trash"))).toBe(false);
	mocks.cards.mockResolvedValue(listing("ADMIN", [{ ...card, status: "ARCHIVED" }], "ARCHIVED"));
	expect((await render({ filter: "ARCHIVED" })).some((node) => typeof node.props.href === "string" && node.props.href.includes("trash"))).toBe(false);
	await expect(render({ trash: "1" })).rejects.toThrow("REDIRECT:/projects?filter=ARCHIVED");
	expect(mocks.cards).toHaveBeenCalledTimes(2);
});

it.each(["ADMIN", "GM"])("puts Archive on each current card and Restore on each archived card for %s", async (role) => {
	mocks.cards.mockResolvedValue(listing(role));
	expect((await render()).find((node) => node.type === ProjectCard)?.props.action).toBe("archive");
	mocks.cards.mockResolvedValue(listing(role, [{ ...card, status: "ARCHIVED" }], "ARCHIVED"));
	expect((await render({ filter: "ARCHIVED" })).find((node) => node.type === ProjectCard)?.props.action).toBe("restore");
});

it("keeps Archive and New project reachable when there are no projects at all", async () => {
	mocks.cards.mockResolvedValue(listing("ADMIN", []));
	const nodes = await render();
	expect(nodes.some((node) => node.props.href === "/projects?filter=ARCHIVED")).toBe(true);
	expect(nodes.filter((node) => node.props.href === "/projects/new").length).toBeGreaterThanOrEqual(2);
});
