import type { UserRole } from "@prisma/client";
export type Entitlements = { summary: string; can: string[]; cannot: string[] };
const retired = {
  summary:
    "This historical role no longer has access to the internal TWD system.",
  can: [],
  cannot: ["Sign in or change records. Historical attribution is preserved."],
};
export const ENTITLEMENTS: Record<UserRole, Entitlements> = {
  SLW_SUBMITTER: retired,
  TWD_VIEWER: retired,
  ADMIN: {
    summary:
      "You maintain TWD projects and manage their documents and retained records.",
    can: [
      "Register and update projects, milestones and responsible personnel.",
      "Review and edit descriptions for uploaded document versions.",
      "Upload, categorize, version, soft-delete and restore documents.",
      "Issue and manage authorized GM and Admin accounts.",
      "Complete, archive and restore projects.",
    ],
    cannot: [
      "Overwrite file versions or historical evidence.",
      "Change retained historical baselines.",
      "Permanently delete historical records.",
    ],
  },
  GM: {
    summary:
      "You oversee TWD projects and their document history.",
    can: [
      "Inspect all projects, documents and activity history.",
      "Search, preview and download project documents.",
      "Upload documents and replacement versions to active projects.",
      "Review and edit descriptions for uploaded document versions.",
      "Issue and manage authorized GM and Admin accounts.",
      "Archive and restore projects.",
    ],
    cannot: [
      "Create or edit projects; change document titles/categories, delete or restore documents.",
      "Overwrite or delete historical records.",
    ],
  },
};
