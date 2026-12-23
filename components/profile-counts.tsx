"use client";

import { formatCount, formatFilmCount } from "@/lib/format";
import { countFilms } from "@/lib/logs/mine";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";

/**
 * The line of counts at the top of the profile: how many films the person has logged, and how
 * many people they follow. A film logged more than once counts once.
 */
export function ProfileCounts({ around, following }: { around: LogSurroundings; following: number }) {
  const { logs, ready } = useLogsAround(around);

  // The logs live in the browser, so until they are read there is a gray box where the line will be.
  if (!ready) return <div aria-hidden="true" className="mt-3 h-5 w-56 max-w-[70%] rounded-button bg-raised" />;

  return (
    <p className="mt-2.5 text-soft tabular-nums">
      {formatFilmCount(countFilms(logs))} logged, {formatCount(following)}&nbsp;following
    </p>
  );
}
