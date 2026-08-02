import { redirect } from 'next/navigation'
import { createClient } from './supabase/server'
import { prisma } from './prisma'

export async function getCurrentUser() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')          // ← this line is missing

  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    include: { org: true },
  })
  if (!dbUser || !dbUser.isActive) redirect('/login')

  return dbUser
}