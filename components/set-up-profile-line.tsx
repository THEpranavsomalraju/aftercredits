"use client";

import type { Route } from "next";
import Link from "next/link";
import { welcomePath } from "@/lib/auth/paths";
import { useMyProfile } from "@/lib/profile/use-profile";

type SetUpProfileLineProps = {
  /** The page to come back to after the welcome step. Home when left out. */
  next?: string;
  className?: string;
};

/**
 * One quiet line for a person who has not chosen a username yet, pointing at the welcome step.
 * It is only for a copy of the site with no database. Everywhere else WelcomeGate sends them there.
 */
export function SetUpProfileLine({ next, className = "" }: SetUpProfileLineProps) {
  const { details, keptIn } = useMyProfile();
  if (keptIn !== "browser" || details) return null;

  return (
    <p className={`text-sm text-soft ${className}`}>
      No username yet.{" "}
      <Link
        href={welcomePath(next) as Route}
        className="rounded-xs underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink"
      >
        Set up your profile
      </Link>
    </p>
  );
}
