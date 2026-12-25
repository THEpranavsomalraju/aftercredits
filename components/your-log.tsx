"use client";

import Link from "next/link";
import type { Route } from "next";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "@/components/button";
import { Select } from "@/components/field";
import { LogActions } from "@/components/log-actions";
import { LogFilmButton } from "@/components/log-film";
import { logAddress } from "@/components/log-years";
import { OrderChoice } from "@/components/order-choice";
import { Poster } from "@/components/poster";
import { ScreenTitle } from "@/components/profile-parts";
import { Stars } from "@/components/star-rating";
import { formatCount, formatDay, formatDayAndYear, formatFilmCount, formatMonth } from "@/lib/format";
import { logStatus, watchDetailsLine } from "@/lib/logs/log";
import { canBePublished, countFilms, publishAll, rewatchIds, type MyLog } from "@/lib/logs/mine";
import { byMonth, LOG_ORDERS, logDecades, logYears, shownLogs, type LogOrder } from "@/lib/logs/shown";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { creditLine, shownFilm, type Catalogue, type ShownFilm } from "@/lib/logs/view";
import { useMyProfile } from "@/lib/profile/use-profile";

/** A link among the quiet words of a log's row. */
export const quietLink =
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

      {ready && <LogYearNav years={years.map((each) => each.year)} year={year} logHref={logAddress()} />}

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
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <OrderChoice
              choices={LOG_ORDERS}
              chosen={order}
              onChoose={(id) => {
                setOrder(id);
                setPages(1);
              }}
            />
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
                      <LogRow key={log.id} log={log} catalogue={catalogue} rewatch={rewatches.has(log.id)} own={own} />
                    ))}
                  </ul>
                </section>
              );
            })
          ) : (
            <ul className="mt-4 border-t border-line">
              {shown.logs.map((log) => (
                // Out of its month, a day needs its year.
                <LogRow key={log.id} log={log} catalogue={catalogue} rewatch={rewatches.has(log.id)} own={own} withYear />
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

/**
 * The years a log can be narrowed to, as links, with "Every year" first. For a person's own log and for someone
 * else's (/@username/log): `logHref` is the log's address, and a year is `?year=2025` on it. Nothing with no years.
 */
export function LogYearNav({ years, year, logHref }: { years: number[]; year: number | null; logHref: string }) {
  if (years.length === 0) return null;
  return (
    <nav aria-label="Year watched" className="mt-1 flex flex-wrap items-center gap-x-4 text-sm">
      {[null, ...years].map((each) => (
        <Link
          key={each ?? "every"}
          href={(each === null ? logHref : `${logHref}?year=${each}`) as Route}
          aria-current={each === year ? "page" : undefined}
          // Going from year to year keeps the place on the page.
          scroll={false}
          className={`inline-flex min-h-11 min-w-11 items-center rounded-xs tabular-nums sm:min-h-9 sm:min-w-0 ${each === year ? "font-semibold" : "text-soft hover:underline"}`}
        >
          {each ?? "Every year"}
        </Link>
      ))}
    </nav>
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

/** One of the person's own logs as a row: everything they said about the viewing, because this is their own page. */
function LogRow({ log, catalogue, rewatch, own, withYear = false }: { log: MyLog; catalogue: Catalogue; rewatch: boolean; own: boolean; withYear?: boolean }) {
  const film = shownFilm(log.film, catalogue);
  const status = logStatus(log);
  const written = log.text.trim() !== "";

  return (
    <LogLine
      film={film}
      rewatch={rewatch}
      // How they watched it, which cut, where and who with, only when they said.
      details={watchDetailsLine(log)}
      tags={log.tags}
      rating={log.rating}
      didNotFinish={log.didNotFinish}
      watchedOn={log.watchedOn}
      withYear={withYear}
      // Only the person's own log can be changed. The stand-in log is not theirs.
      actions={own ? <LogActions log={log} /> : undefined}
      status={
        written ? (
          <Link href={`/reviews/${log.id}` as Route} className={`tap-room ${quietLink}`}>
            {status}
            <span className="sr-only">: read what you wrote about {film.title}</span>
          </Link>
        ) : (
          status
        )
      }
    />
  );
}

type LogLineProps = {
  film: ShownFilm;
  rewatch: boolean;
  /** The line of details and the tags. Only a person's own log has them: nobody else is ever given either. */
  details?: string;
  tags?: string[];
  rating?: number;
  didNotFinish?: boolean;
  /** What stands between the rating and the day: what was written, as words or as a link to it. */
  status?: ReactNode;
  watchedOn?: string;
  /** Out of its month, a day needs its year. */
  withYear?: boolean;
  /** The menu at the end of the row, on a person's own log: what they can do to this one log. */
  actions?: ReactNode;
};

/**
 * One logged film, set like a line in a cinema programme: a small poster, the
 * title, its credit and how it was watched, then the rating, what was written, and the day.
 * A person's own log and someone else's (/@username/log) are both drawn with it.
 */
export function LogLine({ film, rewatch, details, tags, rating, didNotFinish, status, watchedOn, withYear = false, actions }: LogLineProps) {
  const credit = creditLine(film);
  // With a menu the row has one more column, at its end, as wide as the menu's button.
  const columns = actions
    ? `grid-cols-[44px_minmax(0,1fr)_auto_36px] ${withYear ? "sm:grid-cols-[44px_minmax(0,1fr)_auto_108px_92px_36px]" : "sm:grid-cols-[44px_minmax(0,1fr)_auto_108px_52px_36px]"}`
    : `grid-cols-[44px_minmax(0,1fr)_auto] ${withYear ? "sm:grid-cols-[44px_minmax(0,1fr)_auto_108px_92px]" : "sm:grid-cols-[44px_minmax(0,1fr)_auto_108px_52px]"}`;

  return (
    <li
      className={`grid items-center gap-x-4 gap-y-1 border-b border-line py-3 sm:gap-x-5 ${columns}`}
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
        {details && <p className="text-sm wrap-anywhere text-soft">{details}</p>}
        {tags && tags.length > 0 && <p className="text-sm wrap-anywhere text-soft">Tags: {tags.join(", ")}</p>}
      </div>
      <p className="max-sm:col-start-2 max-sm:row-start-2">
        {rating !== undefined ? <Stars rating={rating} /> : <span className="text-sm text-soft">{didNotFinish ? "Did not finish" : "Not rated"}</span>}
      </p>
      <p className="text-sm text-soft max-sm:col-start-3 max-sm:row-start-2 max-sm:text-right">{status}</p>
      <p className="text-right text-sm whitespace-nowrap text-soft tabular-nums max-sm:col-start-3 max-sm:row-start-1">
        {watchedOn && <time dateTime={watchedOn}>{withYear ? formatDayAndYear(watchedOn) : formatDay(watchedOn)}</time>}
      </p>
      {/* On a phone it stands beside both lines of the row. */}
      {actions && <div className="flex justify-end max-sm:col-start-4 max-sm:row-span-2 max-sm:row-start-1">{actions}</div>}
    </li>
  );
}
