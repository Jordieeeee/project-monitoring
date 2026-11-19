/** Client-safe eligibility rule; legacy enum values are retained for attribution. */
export const INTERNAL_ROLES = ["ADMIN", "GM", "FINANCE"] as const;

/**
 * Roles with full administrator rights: creating, editing and trashing
 * projects and files, and everything else ADMIN can do.
 *
 * FINANCE is here by TWD's decision of 2026-11-19 ("same as admin"). Every
 * administrator-only check reads this list, so taking it back is deleting
 * "FINANCE" here. The last-admin guard is the one deliberate exception: it
 * still requires an account whose role IS `ADMIN`, so the District can never
 * be left with only Finance accounts holding the keys.
 */
export const ADMIN_ROLES = ["ADMIN", "FINANCE"] as const;

export function isInternalRole(role: string): boolean {
  return INTERNAL_ROLES.some((allowed) => allowed === role);
}
export function hasAdminRights(role: string): boolean {
  return ADMIN_ROLES.some((allowed) => allowed === role);
}
export function isInternalPersonnel(user: {
  role: string;
  org: { type: string };
}): boolean {
  return isInternalRole(user.role) && user.org.type === "TWD";
}
