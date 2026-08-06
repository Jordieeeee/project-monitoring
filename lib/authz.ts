import type { UserRole } from '@prisma/client'

/*
  Both guards take the narrowest shape they actually read rather than a whole
  `User`. Every existing caller passes a full row and is unaffected; what this
  buys is that `lib/user-provisioning/policy.ts` can route its org check through
  `assertSameOrg` — so there is one definition of "same organisation" in the
  codebase — without a cast that would quietly accept the wrong object.
*/

export function assertRole(user: { role: UserRole }, ...roles: UserRole[]) {
  if (!roles.includes(user.role)) throw new Error('Forbidden')
}

export function assertSameOrg(user: { orgId: string }, resourceOrgId: string) {
  if (user.orgId !== resourceOrgId) throw new Error('Forbidden')
}