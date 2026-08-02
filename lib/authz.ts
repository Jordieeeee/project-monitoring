import type { User, UserRole } from '@prisma/client'

export function assertRole(user: User, ...roles: UserRole[]) {
  if (!roles.includes(user.role)) throw new Error('Forbidden')
}

export function assertSameOrg(user: User, resourceOrgId: string) {
  if (user.orgId !== resourceOrgId) throw new Error('Forbidden')
}