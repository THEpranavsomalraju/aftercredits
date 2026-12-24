"use client";

import type { Route } from "next";
import Link from "next/link";
import { useMemo } from "react";
import { Button } from "@/components/button";
import { LogFilmButton } from "@/components/log-film";
import { quietAction, SectionHead, sectionClass } from "@/components/profile-parts";
import { formatFilmCount } from "@/lib/format";
import { countFilms } from "@/lib/logs/mine";
import { logYears } from "@/lib/logs/shown";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { useMyProfile } from "@/lib/profile/use-profile";

/** The address of the log, narrowed to one year when one is given. */
export function logAddress(year?: number): Route {
  return (year === undefined ? "/profile/log" : `/profile/log?year=${year}`) as Route;
}

/**
 * "Your log" on the profile: the years the person watched films in, each with how many, and each opening the log
 * for that year. The log itself is on its own screen (components/your-log.tsx). A phone moves the row sideways.
 *
 * The logs are read in the browser (lib/logs/store.ts). When they could not be read it says so, and never shows
 * an empty log. A person who turned "Show my counts" off gets the years without the numbers.
 */
export function LogYears({ around }: { around: LogSurroundings }) {
  const { logs, ready, failed, retry } = useLogsAround(around);
  const profile = useMyProfile();
  const showCounts = profile.status === "ready" && profile.details?.showCounts !== false;
  const years = useMemo(() => logYears(logs), [logs]);
  const films = useMemo(() => countFilms(logs), [logs]);

  return (
    <section aria-labelledby="your-log" className={sectionClass}>
      <SectionHead id="your-log" title="Your log" note={ready && logs.length > 0 && showCounts ? formatFilmCount(films) : undefined}>
        {ready && logs.length > 0 && (
          <Link href={logAddress()} className={quietAction}>
            Whole log
          </Link>
        )}
      </SectionHead>

      {failed ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-soft">Your log didn’t load.</p>
          <Button variant="quiet" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : !ready ? (
        <div aria-busy="true" aria-label="Loading your log" className="h-[76px] rounded-button bg-raised" />
      ) : logs.length === 0 ? (
        <>
          <p className="max-w-[46ch] text-soft">Nothing logged yet</p>
          <div className="mt-4">
            <LogFilmButton>Log a film</LogFilmButton>
          </div>
        </>
      ) : (
        years.length > 0 && (
          <ul className="log-years border-y border-line">
            {years.map(({ year, films: inYear }) => (
              <li key={year}>
                <Link href={logAddress(year)} className="group block rounded-xs py-3.5 pr-4">
                  <span className="block text-xl leading-tight font-semibold tabular-nums group-hover:underline group-hover:underline-offset-4">{year}</span>
                  {showCounts && <span className="block text-sm text-soft tabular-nums">{formatFilmCount(inYear)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )
      )}
    </section>
  );
}
