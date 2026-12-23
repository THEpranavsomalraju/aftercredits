"use client";

import Link from "next/link";
import type { Route } from "next";
import { useMemo, useState, type CSSProperties } from "react";
import { Button } from "@/components/button";
import { Select } from "@/components/field";
import { LogFilmButton } from "@/components/log-film";
import { Poster } from "@/components/poster";
import { Stars } from "@/components/star-rating";
import { PROFILE_NEWEST_LOGS } from "@/lib/config";
import { formatCount, formatDay, formatDayAndYear, formatFilmCount, formatMonth } from "@/lib/format";
import { logStatus, watchDetailsLine } from "@/lib/logs/log";
import { canBePublished, countFilms, publishAll, rewatchIds, type MyLog } from "@/lib/logs/mine";
import { byMonth, LOG_ORDERS, logDecades, newestLogs, shownLogs, type LogOrder } from "@/lib/logs/shown";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { creditLine, shownFilm, type Catalogue } from "@/lib/logs/view";
import { useProfileDetails } from "@/lib/profile/use-profile";

const quietLink =
  "cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/** "1 log" or "1,560 logs". */
function logCount(count: number): string {
  return `${formatCount(count)}\u00a0${count === 1 ? "log" : "logs"}`;
}

/**
 * "Watched lately": the newest few logs, near the top of the profile, with a way down to
 * the whole log. Not there when no log has a watch date.
 */
export function WatchedLately({ around }: { around: LogSurroundings }) {
  const { logs, ready, catalogue } = useLogsAround(around);
  const rewatches = useMemo(() => rewatchIds(logs), [logs]);
  const newest = useMemo(() => newestLogs(logs, PROFILE_NEWEST_LOGS), [logs]);
  if (ready && newest.length === 0) return null;

  return (
    <section aria-labelledby="watched-lately" className="mt-10 max-w-[760px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="watched-lately" className="text-xl leading-tight font-semibold">
          Watched lately
        </h2>
        <a href="#your-log" className={`tap-room text-sm ${quietLink}`}>
          See your whole log
        </a>
      </div>
      {ready ? (
        <ul className="mt-2">
          {newest.map((log) => (
            <LogRow key={log.id} log={log} catalogue={catalogue} rewatch={rewatches.has(log.id)} heading="h3" />
          ))}
        </ul>
      ) : (
        <div aria-busy="true" aria-label="Loading what you watched lately">
          {Array.from({ length: PROFILE_NEWEST_LOGS }, (_, row) => (
            <div key={row} className="mt-2.5 h-[60px] rounded-button bg-raised" />
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * "Your log" on the profile: every film the person logged, whatever made the log, newest
 * first and grouped by month. A long history is shown a page at a time, and can be put in
 * order by rating or narrowed to one release decade.
 *
 * The logs live in the browser (lib/logs/store.ts), so the server draws gray boxes and the
 * rows arrive once the logs have been read.
 */
export function YourLog({ around }: { around: LogSurroundings }) {
  const { logs, own, ready, catalogue, change } = useLogsAround(around);
  const { details, ready: detailsReady } = useProfileDetails();
  // "Show my counts" in "Edit profile" also covers the counts here.
  const showCounts = detailsReady && details?.showCounts !== false;
  const [order, setOrder] = useState<LogOrder>("watched");
  const [chosenDecade, setChosenDecade] = useState<number | null>(null);
  const [pages, setPages] = useState(1);

  const decades = useMemo(() => logDecades(logs), [logs]);
  const rewatches = useMemo(() => rewatchIds(logs), [logs]);
  const films = useMemo(() => countFilms(logs), [logs]);
  // A log can leave while a decade is chosen. A decade with no films left means every film again.
  const decade = chosenDecade !== null && decades.includes(chosenDecade) ? chosenDecade : null;
  const shown = useMemo(() => shownLogs(logs, { order, decade, pages }), [logs, order, decade, pages]);

  return (
    <section aria-labelledby="your-log" className="mt-10 max-w-[760px]">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id="your-log" className="scroll-mt-20 text-xl leading-tight font-semibold">
          Your log
        </h2>
        {ready && showCounts && logs.length > 0 && (
          <p className="text-sm text-soft tabular-nums">
            {decade === null
              ? films === logs.length
                ? formatFilmCount(films)
                : `${formatFilmCount(films)}, ${logCount(logs.length)}`
              : `${logCount(shown.total)} of films from the ${decade}s`}
          </p>
        )}
      </div>

      {!ready ? (
        <div aria-busy="true" aria-label="Loading your log">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="mt-2.5 h-[60px] rounded-button bg-raised" />
          ))}
        </div>
      ) : logs.length === 0 ? (
        <>
          <p className="mt-2 max-w-[46ch] text-soft">Nothing logged yet. Log the last film you watched, and it starts here.</p>
          <div className="mt-4">
            <LogFilmButton>Log a film</LogFilmButton>
          </div>
        </>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
            <div role="group" aria-label="Order" className="flex flex-wrap items-center gap-x-4 text-sm">
              <span aria-hidden="true" className="text-soft">
                Order
              </span>
              {LOG_ORDERS.map((choice) => (
                <button
                  key={choice.id}
                  type="button"
                  aria-pressed={choice.id === order}
                  onClick={() => {
                    setOrder(choice.id);
                    setPages(1);
                  }}
                  className={`min-h-11 cursor-pointer rounded-xs sm:min-h-9 ${choice.id === order ? "font-semibold" : "text-soft hover:underline"}`}
                >
                  {choice.label}
                </button>
              ))}
            </div>
            {decades.length > 1 && (
              <Select
                aria-label="Release decade"
                value={decade ?? ""}
                className="w-44"
                onChange={(event) => {
                  setChosenDecade(event.target.value === "" ? null : Number(event.target.value));
                  setPages(1);
                }}
              >
                <option value="">Every decade</option>
                {decades.map((each) => (
                  <option key={each} value={each}>
                    {each}s
                  </option>
                ))}
              </Select>
            )}
          </div>

          {/* Only the person's own logs can be published. The stand-in log is not theirs. */}
          {own && <PublishPrivateReviews logs={logs} onPublish={() => change(publishAll)} />}

          {order === "watched" ? (
            byMonth(shown.logs).map(({ month, logs: inMonth }) => {
              const name = month === "" ? "No watch date" : formatMonth(month);
              return (
                <section key={month} aria-label={name}>
                  <h3 className="mt-7 border-b border-line pb-2 text-sm text-soft">{name}</h3>
                  <ul>
                    {inMonth.map((log) => (
                      <LogRow key={log.id} log={log} catalogue={catalogue} rewatch={rewatches.has(log.id)} />
                    ))}
                  </ul>
                </section>
              );
            })
          ) : (
            <ul className="mt-4 border-t border-line">
              {shown.logs.map((log) => (
                // Out of its month, a day needs its year.
                <LogRow key={log.id} log={log} catalogue={catalogue} rewatch={rewatches.has(log.id)} withYear />
              ))}
            </ul>
          )}

          {shown.logs.length < shown.total && (
            <div className="mt-8 flex flex-col items-center gap-3">
              {showCounts && (
                <p className="text-sm text-soft tabular-nums">
                  Showing {formatCount(shown.logs.length)} of {formatCount(shown.total)}
                </p>
              )}
              <Button variant="quiet" onClick={() => setPages(pages + 1)}>
                Show more
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/**
 * One line, there only while the person has reviews that are long enough to publish and kept
 * private: how many, and one way to publish them all. It asks once before it does.
 */
function PublishPrivateReviews({ logs, onPublish }: { logs: MyLog[]; onPublish: () => void }) {
  const [asking, setAsking] = useState(false);
  const [published, setPublished] = useState(0);
  const waiting = useMemo(() => logs.filter(canBePublished).length, [logs]);
  const reviews = (count: number) => `${formatCount(count)} ${count === 1 ? "review" : "reviews"}`;

  if (waiting === 0) {
    return published > 0 ? (
      <p role="status" className="mt-3 text-sm text-soft tabular-nums">
        {reviews(published)} published. Each can be made private again from its own page.
      </p>
    ) : null;
  }

  return (
    <p className="mt-3 flex flex-wrap items-baseline gap-x-4 text-sm text-soft tabular-nums">
      {asking ? (
        <>
          <span role="status">
            Publish {reviews(waiting)}? Each keeps the date you watched the film, and nobody is told. You can make any of them
            private again.
          </span>
          <button
            type="button"
            className={`${quietLink} min-h-11 sm:min-h-9`}
            onClick={() => {
              setPublished(waiting);
              setAsking(false);
              onPublish();
            }}
          >
            Yes, publish {waiting === 1 ? "it" : "them"}
          </button>
          <button type="button" className={`${quietLink} min-h-11 sm:min-h-9`} onClick={() => setAsking(false)}>
            Not now
          </button>
        </>
      ) : (
        <>
          <span>
            {reviews(waiting)} {waiting === 1 ? "is" : "are"} private and long enough to publish.
          </span>
          <button type="button" className={`${quietLink} min-h-11 sm:min-h-9`} onClick={() => setAsking(true)}>
            Publish {waiting === 1 ? "it" : "them all"}
          </button>
        </>
      )}
    </p>
  );
}

type LogRowProps = {
  log: MyLog;
  catalogue: Catalogue;
  rewatch: boolean;
  withYear?: boolean;
  /** The level of the title, one below the heading the row sits under. */
  heading?: "h3" | "h4";
};

/**
 * One logged film, set like a line in a cinema programme: a small poster, the
 * title, its credit and how it was watched, then the rating, what was written, and the day.
 */
function LogRow({ log, catalogue, rewatch, withYear = false, heading: Title = "h4" }: LogRowProps) {
  const film = shownFilm(log.film, catalogue);
  const credit = creditLine(film);
  const details = watchDetailsLine(log);
  const status = logStatus(log);
  const written = log.text.trim() !== "";

  return (
    <li
      className={`grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-line py-3 sm:gap-x-5 ${
        withYear ? "sm:grid-cols-[44px_minmax(0,1fr)_auto_108px_92px]" : "sm:grid-cols-[44px_minmax(0,1fr)_auto_108px_52px]"
      }`}
      // Stars take the film's own color, when we know it.
      style={film.accent ? ({ "--accent": film.accent } as CSSProperties) : undefined}
    >
      <div className="max-sm:row-span-2">
        <Poster title={film.title} src={film.poster} color={film.accent} sizes="44px" decorative />
      </div>
      <div className="min-w-0">
        <Title className="leading-snug font-semibold wrap-anywhere">
          {film.href ? (
            <Link href={film.href as Route} className="hover:underline">
              {film.title}
            </Link>
          ) : (
            film.title
          )}
        </Title>
        {(credit || rewatch) && <p className="text-sm text-soft">{[credit, rewatch ? "Rewatch" : ""].filter(Boolean).join(" \u00b7 ")}</p>}
        {/* How they watched it, which cut, where and who with, only when they said. This is their own page, so the line is the full one. */}
        {details && <p className="text-sm wrap-anywhere text-soft">{details}</p>}
        {log.tags && log.tags.length > 0 && <p className="text-sm wrap-anywhere text-soft">Tags: {log.tags.join(", ")}</p>}
      </div>
      <p className="max-sm:col-start-2 max-sm:row-start-2">
        {log.rating !== undefined ? (
          <Stars rating={log.rating} />
        ) : (
          <span className="text-sm text-soft">{log.didNotFinish ? "Did not finish" : "Not rated"}</span>
        )}
      </p>
      <p className="text-sm text-soft max-sm:col-start-3 max-sm:row-start-2 max-sm:text-right">
        {written ? (
          <Link href={`/reviews/${log.id}` as Route} className={quietLink}>
            {status}
            <span className="sr-only">: read what you wrote about {film.title}</span>
          </Link>
        ) : (
          status
        )}
      </p>
      <p className="text-right text-sm whitespace-nowrap text-soft tabular-nums max-sm:col-start-3 max-sm:row-start-1">
        {log.watchedOn && <time dateTime={log.watchedOn}>{withYear ? formatDayAndYear(log.watchedOn) : formatDay(log.watchedOn)}</time>}
      </p>
    </li>
  );
}
