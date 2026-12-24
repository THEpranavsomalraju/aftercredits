"use client";

import type { Route } from "next";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { Button } from "@/components/button";
import { LogFilmButton } from "@/components/log-film";
import { quietAction, quietLink, SectionHead, sectionClass } from "@/components/profile-parts";
import { PROFILE_LOG_YEARS_SHOWN } from "@/lib/config";
import { formatFilmCount } from "@/lib/format";
import { countFilms } from "@/lib/logs/mine";
import { logYears } from "@/lib/logs/shown";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";

/** The address of the log, narrowed to one year when one is given. */
export function logAddress(year?: number): Route {
  return (year === undefined ? "/profile/log" : `/profile/log?year=${year}`) as Route;
}

/**
 * "Your log" on the profile: the years the person watched films in, each with how many, and each opening the log
 * for that year. The log itself is on its own screen (components/your-log.tsx). The years are a grid of equal
 * cells (.log-years in app/globals.css), the newest `PROFILE_LOG_YEARS_SHOWN` of them until "Earlier years" is pressed.
 *
 * The logs are read in the browser (lib/logs/store.ts). When they could not be read it says so, and never shows
 * an empty log. The counts come from the same logs as the years, so a year is never drawn without its count:
 * they are the person's own way into their log, and "Show my counts" is about the line under their name.
 */
export function LogYears({ around }: { around: LogSurroundings }) {
  const { logs, ready, failed, retry } = useLogsAround(around);
  const years = useMemo(() => logYears(logs), [logs]);
  const films = useMemo(() => countFilms(logs), [logs]);
  const [everyYear, setEveryYear] = useState(false);
  const yearsId = useId();
  const shown = everyYear ? years : years.slice(0, PROFILE_LOG_YEARS_SHOWN);

  return (
    <section aria-labelledby="your-log" className={sectionClass}>
      <SectionHead id="your-log" title="Your log" note={ready && logs.length > 0 ? formatFilmCount(films) : undefined}>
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
          <>
            <ul id={yearsId} className="log-years">
              {shown.map(({ year, films: inYear }) => (
                <li key={year}>
                  <Link href={logAddress(year)} className="group block rounded-xs py-3.5 pr-2 sm:pr-4">
                    <span className="block text-xl leading-tight font-semibold tabular-nums group-hover:underline group-hover:underline-offset-4">{year}</span>
                    <span className="block text-sm text-soft tabular-nums">{formatFilmCount(inYear)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {years.length > PROFILE_LOG_YEARS_SHOWN && (
              <button type="button" aria-expanded={everyYear} aria-controls={yearsId} onClick={() => setEveryYear(!everyYear)} className={`${quietLink} mt-3`}>
                {everyYear ? "Fewer years" : "Earlier years"}
              </button>
            )}
          </>
        )
      )}
    </section>
  );
}
