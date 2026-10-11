import "server-only";
import { cookies } from "next/headers";
import {
  ACCESS_COOKIE_NAME,
  flowFromCookie,
  confinementPathFor,
} from "./password-reset";
import { isInternalPersonnel } from "./internal-access";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import { prisma } from "./prisma";

export const getCurrentUser = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  // A confined recovery session must not invoke application actions even from a public password URL.
  const confined = flowFromCookie(
    (await cookies()).get(ACCESS_COOKIE_NAME)?.value,
  );
  if (confined) redirect(confinementPathFor(confined));
  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    include: { org: true },
  });
  // A profile row that is missing, still awaiting activation, or deactivated is
  // not an account this system recognises. The proxy makes the same call one
  // layer earlier and additionally signs the session out globally
  // (`lib/supabase/proxy.ts`); this check stays because the proxy is a network
  // boundary and never the authorization (CLAUDE.md §7.1).
  if (!dbUser || dbUser.status !== "ACTIVE" || !isInternalPersonnel(dbUser))
    redirect("/login");

  return dbUser;
});
