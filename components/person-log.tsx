"use client";

import type { Route } from "next";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/button";
import { ScreenTitle } from "@/components/profile-parts";
import { LogLine, LogYearNav, quietLink } from "@/components/your-log";
import { ask, refusal } from "@/lib/api/ask";
import { formatFilmCount, formatMonth } from "@/lib/format";
import { byMonth } from "@/lib/logs/shown";
import { logYearSchema, personAddress, personLogsAnswerSchema, type PersonLogYear, type PublicLog } from "@/lib/people/shown";

type LogsPage = { logs: PublicLog[]; next: string | null };

type PersonLogProps = {
  /** Whose log this is. */
  username: string;
  /** The name the heading uses for them. */
  name: string;
  /** The years they watched films in, newest first. A count is null when they keep their counts to themselves. */
  years: PersonLogYear[];
  /** How many films they logged in all. Null when they keep their counts to themselves. */
  filmsLogged: number | null;
  /** The first page of logs as the server read them for this reader, and the year it read them for: null is every year. */
  start: LogsPage;
  startYear: number | null;
};

const NOT_LOADED = "The log didn’t load.";
const MORE_NOT_LOADED = "More of the log didn’t load. Try again.";

/** One page of a person's log from GET /api/v1/people/:username/logs, or the line to show when it did not come. */
async function readPage(username: string, year: number | null, after: string | null, notLoaded: string): Promise<LogsPage | string> {
  const asked = new URLSearchParams({ ...(after !== null && { after }), ...(year !== null && { year: String(year) }) });
  const answer = await ask("GET", `/api/v1/people/${encodeURIComponent(username)}/logs?${asked}`);
  const page = answer.answered && answer.ok ? personLogsAnswerSchema.safeParse(answer.body) : null;
  return page?.success ? page.data : (answer.answered && refusal(answer.body)) || notLoaded;
}

/**
 * Someone else's whole log, beside their profile's side column (/@username/log): every log they let others see,
 * newest first and grouped by month, a page at a time (GET /api/v1/people/:username/logs). The year is part of
 * the address (`?year=2025`), as on a person's own log, and is read in the browser like theirs, so going from
 * year to year never waits for the whole page.
 *
 * A row is the film, the rating and the day, with "Rewatch" and a link to the review when there is one to read.
 * Who they watched with, their tags and where they watched are not here: the server never sends them.
 */
export function PersonLog(props: PersonLogProps) {
  // Starting again for each year puts the pages back to how they begin.
  // Read by the same rule the server and the route use. Anything that is not a year means every year.
  const year = logYearSchema.safeParse(useSearchParams().get("year") ?? undefined).data ?? null;
  return <LogOfYear key={year ?? "every"} {...props} year={year} />;
}

function LogOfYear({ username, name, year, years, filmsLogged, start, startYear }: PersonLogProps & { year: number | null }) {
  // The server read the first page for the year the page was opened with. Any other year is asked for here.
  const [page, setPage] = useState<LogsPage | null>(year === startYear ? start : null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Counts the tries at the first page, so "Try again" asks once more.
  const [tries, setTries] = useState(0);

  const waiting = page === null && problem === null;
  useEffect(() => {
    if (!waiting) return;
    let left = false;
    void readPage(username, year, null, NOT_LOADED).then((read) => {
      if (left) return;
      if (typeof read === "string") setProblem(read);
      else setPage(read);
    });
    return () => {
      left = true;
    };
  }, [waiting, username, year, tries]);

  const logHref = personAddress(username, "log");
  const films = year === null ? filmsLogged : (years.find((each) => each.year === year)?.films ?? null);
  const logs = page?.logs ?? [];
  const next = page?.next ?? null;

  async function showMore() {
    if (page === null || next === null) return;
    setLoading(true);
    setProblem(null);
    const read = await readPage(username, year, next, MORE_NOT_LOADED);
    setLoading(false);
    if (typeof read === "string") return setProblem(read);
    // A log can move onto the next page while this one is read, so one already shown is not shown twice.
    setPage({ logs: [...page.logs, ...read.logs.filter((one) => !page.logs.some((other) => other.id === one.id))], next: read.next });
  }

  return (
    <section aria-labelledby="whole-log" className="mt-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <ScreenTitle id="whole-log">{name}’s log</ScreenTitle>
        {films !== null && films > 0 && (
          <p className="text-sm text-soft tabular-nums">
            {formatFilmCount(films)}
            {year !== null && ` watched in ${year}`}
          </p>
        )}
      </div>

      <LogYearNav years={years.map((each) => each.year)} year={year} logHref={logHref} />

      {page === null ? (
        problem === null ? (
          <div aria-busy="true" aria-label={`Loading ${name}’s log`}>
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="mt-2.5 h-[60px] rounded-button bg-raised" />
            ))}
          </div>
        ) : (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="text-soft">{problem}</p>
            <Button
              variant="quiet"
              onClick={() => {
                setProblem(null);
                setTries(tries + 1);
              }}
            >
              Try again
            </Button>
          </div>
        )
      ) : logs.length === 0 ? (
        <p className="mt-2 max-w-[46ch] text-soft">{year === null ? "Nothing logged yet" : `No films watched in ${year}.`}</p>
      ) : (
        byMonth(logs).map(({ month, logs: inMonth }) => {
          const monthName = month === "" ? "No watch date" : formatMonth(month);
          return (
            <section key={month} aria-label={monthName}>
              <h3 className="mt-7 border-b border-line pb-2 text-sm text-soft">{monthName}</h3>
              <ul>
                {inMonth.map((log) => (
                  <LogLine
                    key={log.id}
                    film={{ ...log.film, href: `/films/${log.film.filmId}` }}
                    rewatch={log.rewatch}
                    rating={log.rating}
                    didNotFinish={log.didNotFinish}
                    watchedOn={log.watchedOn}
                    status={
                      log.reviewed ? (
                        <Link href={`/reviews/${log.id}` as Route} className={`tap-room ${quietLink}`}>
                          Reviewed
                          <span className="sr-only">
                            : read what {name} wrote about {log.film.title}
                          </span>
                        </Link>
                      ) : (
                        // Beside a rating, where the stars would otherwise hide it.
                        log.didNotFinish && log.rating !== undefined && "Did not finish"
                      )
                    }
                  />
                ))}
              </ul>
            </section>
          );
        })
      )}

      {page !== null && problem && (
        <p role="alert" className="mt-4 text-sm text-soft">
          {problem}
        </p>
      )}
      {next !== null && (
        <div className="mt-8 flex flex-col items-center gap-3">
          <Button variant="quiet" disabled={loading} onClick={() => void showMore()}>
            Show more
          </Button>
        </div>
      )}
    </section>
  );
}
