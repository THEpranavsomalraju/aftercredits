"use client";

import type { Route } from "next";
import Link from "next/link";
import { useProfileDetails } from "@/lib/profile/use-profile";

type SetUpProfileLineProps = {
  /** The page to come back to after the welcome step. Home when left out. */
  next?: string;
  className?: string;
};

/**
 * One quiet line for a person who has not chosen a username yet, pointing at the welcome step.
 * It draws nothing for a person who has one, and nothing until the browser's profile has been read.
 */
export function SetUpProfileLine({ next, className = "" }: SetUpProfileLineProps) {
  const { details, ready } = useProfileDetails();
  if (!ready || details) return null;

  const welcome = next ? `/welcome?next=${encodeURIComponent(next)}` : "/welcome";

  return (
    <p className={`text-sm text-soft ${className}`}>
      No username yet.{" "}
      <Link
        href={welcome as Route}
        className="rounded-xs underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink"
      >
        Set up your profile
      </Link>
    </p>
  );
}
