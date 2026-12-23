"use client";

import { formatCount, formatFilmCount } from "@/lib/format";
import { countFilms } from "@/lib/logs/mine";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { useProfileDetails } from "@/lib/profile/use-profile";

/**
 * The line of counts at the top of the profile: how many films the person has logged, and how
 * many people they follow. A film logged more than once counts once.
 * A person who turned "Show my counts" off in "Edit profile" gets no line at all.
 */
export function ProfileCounts({ around, following }: { around: LogSurroundings; following: number }) {
  const { logs, ready } = useLogsAround(around);
  const { details, ready: profileRead } = useProfileDetails();

  // The logs live in the browser, so until they are read there is a gray box where the line will be.
  if (!ready || !profileRead) return <div aria-hidden="true" className="mt-3 h-5 w-56 max-w-[70%] rounded-button bg-raised" />;
  if (details?.showCounts === false) return null;

  return (
    <p className="mt-2.5 text-soft tabular-nums">
      {formatFilmCount(countFilms(logs))} logged, {formatCount(following)}&nbsp;following
    </p>
  );
}
