"use client";

import Link from "next/link";
import { formatCount, formatFilmCount } from "@/lib/format";
import { countFilms } from "@/lib/logs/mine";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { useMyProfile } from "@/lib/profile/use-profile";

/**
 * The line of counts at the top of the profile: how many films the person has logged, and how
 * many people they follow. A film logged more than once counts once.
 * A person who turned "Show my counts" off in "Edit profile" gets no line at all.
 */
export function ProfileCounts({ around, following }: { around: LogSurroundings; following: number }) {
  const { logs, ready, failed } = useLogsAround(around);
  const { status, details } = useMyProfile();

  // A count is never made from logs that could not be read. "Your log" further down says so.
  if (failed) return null;
  // The logs are read in the browser, so until then there is a gray box where the line will be.
  if (!ready || status === "loading") return <div aria-hidden="true" className="mt-3 h-5 w-56 max-w-[70%] rounded-button bg-raised" />;
  // When the choice could not be read, the counts stay hidden, in case that is what the person chose.
  if (status === "failed" || details?.showCounts === false) return null;

  return (
    <p className="mt-2.5 text-soft tabular-nums">
      {formatFilmCount(countFilms(logs))} logged,{" "}
      {/* The person's own list of who they follow. Nobody else is shown it, or this number. */}
      <Link href="/profile/following" className="tap-room rounded-xs underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink">
        {formatCount(following)}&nbsp;following
      </Link>
    </p>
  );
}
