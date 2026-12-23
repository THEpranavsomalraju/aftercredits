"use client";

import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { welcomePath } from "@/lib/auth/paths";
import { useMyProfile } from "@/lib/profile/use-profile";

/**
 * Sends a person who left the welcome step without finishing back to it, from any signed-in page, keeping the
 * page they were going to. It draws nothing.
 *
 * It only acts when the server has said this person has no username. While that is loading, or when it could
 * not be asked, everyone stays where they are, so a broken database never sends anyone round in circles.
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
