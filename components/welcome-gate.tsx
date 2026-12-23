"use client";

import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { welcomePath } from "@/lib/auth/paths";
import { useMyProfile } from "@/lib/profile/use-profile";

/**
 * Sends a person who left the welcome step without finishing back to it, keeping the page they were going to.
 * It only acts when the server has said they have no username, so a broken database never moves anyone.
 *
 * The sign-in gate (proxy.ts) decides the same thing before the page is drawn, so this is the second check. It
 * still acts when the gate could not ask the database.
 */
export function WelcomeGate() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const { needsUsername } = useMyProfile();

  useEffect(() => {
    if (needsUsername) router.replace(welcomePath(search ? `${pathname}?${search}` : pathname) as Route);
  }, [needsUsername, pathname, router, search]);

  return null;
}
