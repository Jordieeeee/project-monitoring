/** Client-safe eligibility rule; legacy enum values are retained for attribution. */
export const INTERNAL_ROLES = ["ADMIN", "GM"] as const;
export function isInternalRole(role: string): boolean {
  return INTERNAL_ROLES.some((allowed) => allowed === role);
}
export function isInternalPersonnel(user: {
  role: string;
  org: { type: string };
}): boolean {
  return isInternalRole(user.role) && user.org.type === "TWD";
}
