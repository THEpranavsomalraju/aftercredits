"use client";

import Link from "next/link";
import type { Route } from "next";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type CSSProperties } from "react";
import { Button } from "@/components/button";
import { Select } from "@/components/field";
import { LogFilmButton } from "@/components/log-film";
import { logAddress } from "@/components/log-years";
import { Poster } from "@/components/poster";
import { ScreenTitle } from "@/components/profile-parts";
import { Stars } from "@/components/star-rating";
import { formatCount, formatDay, formatDayAndYear, formatFilmCount, formatMonth } from "@/lib/format";
import { logStatus, watchDetailsLine } from "@/lib/logs/log";
import { canBePublished, countFilms, publishAll, rewatchIds, type MyLog } from "@/lib/logs/mine";
import { byMonth, LOG_ORDERS, logDecades, logYears, shownLogs, type LogOrder } from "@/lib/logs/shown";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { creditLine, shownFilm, type Catalogue } from "@/lib/logs/view";
import { useMyProfile } from "@/lib/profile/use-profile";

const quietLink =
  "cursor-pointer rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

/** "1 log" or "1,560 logs". */
function logCount(count: number): string {
  return `${formatCount(count)}\u00a0${count === 1 ? "log" : "logs"}`;
}

/**
 * The whole log, on its own screen beside the profile's side column (/profile/log): every film the person
 * logged, whatever made the log, newest first and grouped by month. A long history is shown a page at a time,
 * and can be put in order by rating, narrowed to one release decade, or to the year it was watched in. The year
 * is part of the address (`?year=2025`), so the years on the profile link straight to it and Back works.
 *
 * The logs are read in the browser (lib/logs/store.ts), so the server draws gray boxes and the
 * rows arrive once the logs have been read. When they could not be read it says so, and never shows an empty log.
 */
export function YourLog({ around }: { around: LogSurroundings }) {
  // Starting again for each year puts the order, the decade and the pages back to how they begin.
  const year = useChosenYear();
  return <LogOfYear key={year ?? "every"} around={around} year={year} />;
}

/** The year in the address, or null for every year. Anything that is not a year means every year. */
function useChosenYear(): number | null {
  const asked = useSearchParams().get("year") ?? "";
  return /^\d{4}$/.test(asked) ? Number(asked) : null;
}

function LogOfYear({ around, year }: { around: LogSurroundings; year: number | null }) {
  const { logs: every, own, ready, failed, retry, catalogue, change } = useLogsAround(around);
  const [order, setOrder] = useState<LogOrder>("watched");
  const [chosenDecade, setChosenDecade] = useState<number | null>(null);
  const [pages, setPages] = useState(1);
  // "Show my counts" in "Edit profile". Off, the log never says how many films or logs there are.
  // Nothing is counted until the choice has been read, so a hidden count never shows for a moment first.
  const profile = useMyProfile();
  const showCounts = profile.status === "ready" && profile.details?.showCounts !== false;

  const years = useMemo(() => logYears(every), [every]);
  // Everything below is about the logs of the chosen year, or about every log.
  const logs = useMemo(() => (year === null ? every : every.filter((log) => log.watchedOn?.startsWith(`${year}-`))), [every, year]);
  const decades = useMemo(() => logDecades(logs), [logs]);
  const rewatches = useMemo(() => rewatchIds(every), [every]);
  const films = useMemo(() => countFilms(logs), [logs]);
  // A log can leave while a decade is chosen. A decade with no films left means every film again.
  const decade = chosenDecade !== null && decades.includes(chosenDecade) ? chosenDecade : null;
  const shown = useMemo(() => shownLogs(logs, { order, decade, pages }), [logs, order, decade, pages]);
  const inYear = year === null ? "" : ` watched in ${year}`;

  return (
    <section aria-labelledby="whole-log" className="mt-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        {/* Its own id: the profile's sections, which have "Your log" too, are kept hidden in the page while this screen is open. */}
        <ScreenTitle id="whole-log">Your log</ScreenTitle>
        {ready && logs.length > 0 && showCounts && (
          <p className="text-sm text-soft tabular-nums">
            {decade === null
              ? films === logs.length
                ? `${formatFilmCount(films)}${inYear}`
                : `${formatFilmCount(films)}, ${logCount(logs.length)}${inYear}`
              : `${logCount(shown.total)} of films from the ${decade}s${inYear}`}
          </p>
        )}
      </div>

      {ready && years.length > 0 && (
        <nav aria-label="Year watched" className="mt-1 flex flex-wrap items-center gap-x-4 text-sm">
          {[null, ...years.map((each) => each.year)].map((each) => (
            <Link
              key={each ?? "every"}
              href={logAddress(each ?? undefined)}
              aria-current={each === year ? "page" : undefined}
              // Going from year to year keeps the place on the page.
              scroll={false}
              className={`inline-flex min-h-11 min-w-11 items-center rounded-xs tabular-nums sm:min-h-9 sm:min-w-0 ${each === year ? "font-semibold" : "text-soft hover:underline"}`}
            >
              {each ?? "Every year"}
            </Link>
          ))}
        </nav>
      )}

      {failed ? (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-soft">Your log didn’t load.</p>
          <Button variant="quiet" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : !ready ? (
        <div aria-busy="true" aria-label="Loading your log">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="mt-2.5 h-[60px] rounded-button bg-raised" />
          ))}
        </div>
      ) : every.length === 0 ? (
        <>
          <p className="mt-2 max-w-[46ch] text-soft">Nothing logged yet</p>
          <div className="mt-4">
            <LogFilmButton>Log a film</LogFilmButton>
          </div>
        </>
      ) : logs.length === 0 ? (
        // An address with a year nothing was watched in.
        <p className="mt-2 max-w-[46ch] text-soft">No films watched in {year}.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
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
                  {formatCount(shown.logs.length)} of {formatCount(shown.total)}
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

/** Publishing every private review was not kept. The reviews are private again by the time this shows. */
const NOT_PUBLISHED = "That didn’t save. Try again.";

/**
 * One line, there only while the person has reviews kept
 * private: how many, and one way to publish them all. It asks once before it does, and says they are published
 * only once that is kept.
 */
function PublishPrivateReviews({ logs, onPublish }: { logs: MyLog[]; onPublish: () => Promise<boolean> }) {
  const [asking, setAsking] = useState(false);
  // How many were published, said only once they are kept. An account answers a moment after the press.
  const [published, setPublished] = useState(0);
  const [failed, setFailed] = useState(false);
  const waiting = useMemo(() => logs.filter(canBePublished).length, [logs]);
  const reviews = (count: number) => `${formatCount(count)} ${count === 1 ? "review" : "reviews"}`;

  if (waiting === 0) {
    return published > 0 ? (
      <p role="status" className="mt-3 text-sm text-soft tabular-nums">
        {reviews(published)} published.
      </p>
    ) : null;
  }

  return (
    <p className="mt-3 flex flex-wrap items-baseline gap-x-4 text-sm text-soft tabular-nums">
      {failed && !asking && <span role="alert">{NOT_PUBLISHED}</span>}
      {asking ? (
        <>
          <span role="status">
            Publish {reviews(waiting)}? Each keeps its watch date, and nobody is told. You can make any of them private
            again.
          </span>
          <button
            type="button"
            className={`${quietLink} min-h-11 sm:min-h-9`}
            onClick={() => {
              const count = waiting;
              setAsking(false);
              setFailed(false);
              setPublished(0);
              void onPublish().then((kept) => (kept ? setPublished(count) : setFailed(true)));
            }}
          >
            Publish
          </button>
          <button type="button" className={`${quietLink} min-h-11 sm:min-h-9`} onClick={() => setAsking(false)}>
            Cancel
          </button>
        </>
      ) : (
        <>
          <span>
            {reviews(waiting)} {waiting === 1 ? "is" : "are"} private.
          </span>
          <button type="button" className={`${quietLink} min-h-11 sm:min-h-9`} onClick={() => setAsking(true)}>
            Publish {waiting === 1 ? "it" : "them all"}
          </button>
        </>
      )}
    </p>
  );
}

/**
 * One logged film, set like a line in a cinema programme: a small poster, the
 * title, its credit and how it was watched, then the rating, what was written, and the day.
 */
function LogRow({ log, catalogue, rewatch, withYear = false }: { log: MyLog; catalogue: Catalogue; rewatch: boolean; withYear?: boolean }) {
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
        <h4 className="leading-snug font-semibold wrap-anywhere">
          {film.href ? (
            <Link href={film.href as Route} className="hover:underline">
              {film.title}
            </Link>
          ) : (
            film.title
          )}
        </h4>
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
