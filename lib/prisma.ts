import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL })

/*
  `passwordHash` is omitted from every user query unless a query selects it by
  name. Pages pass `getCurrentUser()` and user rows around freely, sometimes
  into client components; with the hash omitted at the client, no such path
  can serialise it to a browser. Only lib/server/auth/ asks for it explicitly.
*/
function createPrismaClient() {
  return new PrismaClient({ adapter, omit: { user: { passwordHash: true } } })
}

const globalForPrisma = globalThis as unknown as {
  prisma?: ReturnType<typeof createPrismaClient>
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
