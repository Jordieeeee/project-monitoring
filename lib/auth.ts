import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from './supabase/server'
import { prisma } from './prisma'

export const getCurrentUser = cache(async () => {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    include: { org: true },
  })
  // A profile row that is missing, still awaiting activation, or deactivated is
  // not an account this system recognises. The proxy makes the same call one
  // layer earlier and additionally signs the session out globally
  // (`lib/supabase/proxy.ts`); this check stays because the proxy is a network
  // boundary and never the authorization (CLAUDE.md §7.1).
  if (!dbUser || dbUser.status !== 'ACTIVE') redirect('/login')

  return dbUser
})