import { beforeEach, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";
const mocks = vi.hoisted(() => ({ list: vi.fn(), counts: vi.fn() }));
vi.mock("../queries", () => ({ listProjects: mocks.list, countProjectsByStatus: mocks.counts, visibleStatusesFor: () => ["ONGOING", "COMPLETED", "ARCHIVED"] }));
vi.mock("../actions", () => ({ archiveProject: vi.fn(), unarchiveProject: vi.fn() }));
vi.mock("../trash-actions", () => ({ deleteProject: vi.fn(), restoreDeletedProject: vi.fn() }));
import ProjectsPage from "@/app/(app)/projects/page";
import { DeleteProjectDialog } from "@/app/(app)/projects/_components/delete-project-dialog";
import { RestoreDeletedProject } from "@/app/(app)/projects/_components/restore-deleted-project";
function elements(value: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(value)) return value.flatMap(elements);
  if (!isValidElement<Record<string, unknown>>(value)) return [];
  return [value, ...Object.values(value.props).flatMap(elements)];
}
const project = { id: "p", name: "Water lines", location: null, status: "ONGOING", createdAt: new Date(), createdBy: { name: "Admin" }, _count: { documents: 1 } };
beforeEach(() => {
  vi.clearAllMocks(); mocks.counts.mockResolvedValue({ ALL: 1, ONGOING: 1 });
  mocks.list.mockResolvedValue({ user: { role: "ADMIN" }, projects: [project] });
});
it.each(["ADMIN", "GM"])("keeps upload creation without manual registration for %s", async (role) => {
  mocks.list.mockResolvedValue({ user: { role }, projects: [project] });
  const nodes = elements(await ProjectsPage({ searchParams: Promise.resolve({}) }));
  expect(nodes.some(node => node.props.href === "/projects/new")).toBe(false);
  expect(nodes.some(node => node.props.href === "/documents?upload=1")).toBe(true);
});
it("starts independent status counts while the project list is still loading", async () => {
  let release!: (value: unknown) => void;
  mocks.list.mockReturnValue(new Promise(resolve => { release = resolve; }));
  const rendering = ProjectsPage({ searchParams: Promise.resolve({}) });
  try {
    await vi.waitFor(() => expect(mocks.counts).toHaveBeenCalledTimes(1));
  } finally {
    release({ user: { role: "ADMIN" }, projects: [project] });
    await rendering;
  }
});
it("offers Delete for Admin in both desktop rows and mobile records", async () => {
  const nodes = elements(await ProjectsPage({ searchParams: Promise.resolve({}) }));
  const controls = nodes.filter(node => node.type === DeleteProjectDialog);
  expect(controls).toHaveLength(2);
  expect(controls.every(node => node.props.projectId === "p" && node.props.projectName === "Water lines")).toBe(true);
  expect(nodes.some(node => node.props.href === "/projects?trash=1")).toBe(true);
});
it("does not present Delete or Trash to GM", async () => {
  mocks.list.mockResolvedValue({ user: { role: "GM" }, projects: [project] });
  const nodes = elements(await ProjectsPage({ searchParams: Promise.resolve({ trash: "1" }) }));
  expect(nodes.some(node => node.type === DeleteProjectDialog || node.type === RestoreDeletedProject)).toBe(false);
  expect(nodes.some(node => node.props.href === "/projects?trash=1")).toBe(false);
});
it("offers restore in Trash, without active-project links or delete controls", async () => {
  const nodes = elements(await ProjectsPage({ searchParams: Promise.resolve({ trash: "1" }) }));
  expect(nodes.some(node => node.type === RestoreDeletedProject)).toBe(true);
  expect(nodes.some(node => node.type === DeleteProjectDialog || node.props.href === "/projects/p" || node.props.href === "/projects/p?tab=documents")).toBe(false);
  expect(nodes.some(node => node.props.name === "trash" && node.props.value === "1")).toBe(true);
});
it("keeps Project Trash reachable even after all projects have been deleted", async () => {
  mocks.counts.mockResolvedValue({ ALL: 0 }); mocks.list.mockResolvedValue({ user: { role: "ADMIN" }, projects: [] });
  const nodes = elements(await ProjectsPage({ searchParams: Promise.resolve({}) }));
  expect(nodes.some(node => node.props.href === "/projects?trash=1")).toBe(true);
});
