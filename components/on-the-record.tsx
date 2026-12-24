"use client";

import type { Route } from "next";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Poster } from "@/components/poster";
import { quietLink, SectionHead, sectionClass } from "@/components/profile-parts";
import {
  accuracyLine,
  accuracyOf,
  callsOf,
  closerCountLine,
  closerLine,
  closerOf,
  isSettled,
  recordOpening,
  surprisesOf,
  type Answered,
  type Call,
} from "@/lib/calls/model";
import { useRecord } from "@/lib/calls/use-record";
import { APP_NAME, RECORD_CALLS_SHOWN, RECORD_CALLS_SHOWN_PHONE, RECORD_MIN_GUESSES, RECORD_SURPRISES_SHOWN, TASTE_SCORE_SHOWN } from "@/lib/config";
import { formatCount, formatDay, formatDayAndYear, formatRating, formatScore } from "@/lib/format";
import { filmKeyOf } from "@/lib/logs/mine";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { shownFilm, type Catalogue } from "@/lib/logs/view";
import { localDay } from "@/lib/saved/model";

/**
 * "On the record", on the person's own profile: how far off the site's guesses of their
 * ratings have been, the films that surprised it most, and under those the calls they made themself.
 *
 * Only the person sees it. The record lives in their browser (lib/calls/store.ts).
 *
 * While the Your taste score is hidden (TASTE_SCORE_SHOWN) only their calls are here, each beside the rating
 * they gave. The site's side is left out: its guesses, how far off they were, the surprises, and who was closer.
 */
export function OnTheRecord({ around, withSite = TASTE_SCORE_SHOWN }: { around: LogSurroundings; withSite?: boolean }) {
  const { entries, ready } = useRecord();
  const { catalogue } = useLogsAround(around);
  const accuracy = useMemo(() => accuracyOf(entries), [entries]);
  const surprises = useMemo(() => surprisesOf(entries, RECORD_SURPRISES_SHOWN), [entries]);
  const mine = useMemo(() => callsOf(entries), [entries]);
  // The newest few calls show. The rest wait behind "Show all".
  const [showingAll, setShowingAll] = useState(false);
  const shownCalls = showingAll ? mine.calls : mine.calls.slice(0, RECORD_CALLS_SHOWN);
  const closerCount = withSite ? closerCountLine(mine) : "";
  // Without the site's side, a record of kept guesses and no calls has nothing to show.
  const empty = withSite ? entries.length === 0 : mine.calls.length === 0;

  return (
    <section aria-labelledby="on-the-record" className={sectionClass}>
      <SectionHead id="on-the-record" title="On the record" />

      {/* The record opens by saying what it holds. It is the same for a full record and an empty one, so nothing moves when the record is read. */}
      <p className="-mt-1.5 max-w-[52ch] text-soft">{recordOpening(withSite)}</p>

      {ready && !empty && (
        <>
          {!withSite ? null : accuracy.films >= RECORD_MIN_GUESSES ? (
            <p className="mt-2 max-w-[40ch] text-[clamp(20px,3vw,26px)] leading-tight font-semibold tracking-[-0.01em] text-balance tabular-nums">
              {accuracyLine(accuracy)}
            </p>
          ) : (
            <p className="mt-2 text-soft tabular-nums">
              {accuracy.films === 1 ? "1 guess" : `${formatCount(accuracy.films)} guesses`} on record. The average
              starts at {RECORD_MIN_GUESSES}.
            </p>
          )}

          {withSite && surprises.length > 0 && (
            <section aria-labelledby="surprises" className="mt-6">
              <h3 id="surprises" className="text-sm text-soft">
                Surprises
              </h3>
              <ul className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-x-3 gap-y-5">
                {surprises.map((entry) => (
                  <Surprise key={filmKeyOf(entry.film)} entry={entry} catalogue={catalogue} />
                ))}
              </ul>
            </section>
          )}

          {mine.calls.length > 0 && (
            <section aria-labelledby="your-calls" className={`${withSite ? "mt-8" : "mt-4"} text-sm`}>
              <h3 id="your-calls" className="flex flex-wrap items-baseline gap-x-3 border-b border-line pb-2 text-soft">
                <span>Your calls</span>
                {closerCount && <span className="tabular-nums">{closerCount}</span>}
              </h3>
              <ul id="your-calls-list">
                {shownCalls.map((call, at) => (
                  // A phone shows fewer until the rest are asked for.
                  <CallRow key={filmKeyOf(call.film)} call={call} catalogue={catalogue} withSite={withSite} className={showingAll || at < RECORD_CALLS_SHOWN_PHONE ? "" : "max-sm:hidden"} />
                ))}
              </ul>
              {mine.calls.length > RECORD_CALLS_SHOWN_PHONE && (
                <button
                  type="button"
                  aria-expanded={showingAll}
                  aria-controls="your-calls-list"
                  onClick={() => setShowingAll(!showingAll)}
                  // A wide screen shows more to begin with, so it needs the button only past that many.
                  className={`${quietLink} mt-4 ${mine.calls.length > RECORD_CALLS_SHOWN ? "" : "sm:hidden"}`}
                >
                  {showingAll ? "Show fewer" : `Show all ${formatCount(mine.calls.length)}`}
                </button>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}

/** One surprise: the poster, and under it what the site guessed and what the person gave. */
function Surprise({ entry, catalogue }: { entry: Answered; catalogue: Catalogue }) {
  const film = shownFilm(entry.film, catalogue);

  return (
    <li>
      <Poster
        title={film.title}
        year={film.year}
        src={film.poster}
        color={film.accent}
        href={film.href as Route | undefined}
        sizes="(min-width: 640px) 120px, 30vw"
      />
      <dl className="mt-1.5 text-sm leading-snug tabular-nums">
        <div className="flex justify-between gap-2 text-soft">
          <dt>Guess</dt>
          <dd>{formatScore(entry.site.value)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>You gave</dt>
          <dd>{formatRating(entry.settled.gave)}</dd>
        </div>
      </dl>
    </li>
  );
}

/** A day in the short form the log rows use, with its year only when that is not this year. */
function shortDay(day: string): string {
  return day.startsWith(`${new Date().getFullYear()}-`) ? formatDay(day) : formatDayAndYear(day);
}

/** One of the person's calls: the film, the numbers, and the day it was made or who was closer. */
function CallRow({ call, catalogue, withSite, className }: { call: Call; catalogue: Catalogue; withSite: boolean; className: string }) {
  const film = shownFilm(call.film, catalogue);
  const day = localDay(new Date(call.madeAt));
  const title = film.year === undefined ? film.title : `${film.title} (${film.year})`;
  const site = call.site ? `${APP_NAME} ${formatScore(call.site.value)}` : `no ${APP_NAME} guess`;
  const closer = withSite && isSettled(call) ? closerOf(call) : null;

  return (
    <li className={`flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-line py-2 ${className}`}>
      {film.href ? (
        <Link href={film.href as Route} className="tap-room rounded-xs text-ink hover:underline">
          {title}
        </Link>
      ) : (
        <span>{title}</span>
      )}
      <span className="text-soft tabular-nums">
        You said {formatRating(call.mine)}
        {withSite && <>, {site}</>}
        {isSettled(call) ? (
          <>
            , gave {formatRating(call.settled.gave)}
            {closer && <>. {closerLine(closer)}</>}
          </>
        ) : (
          <>
            , called <time dateTime={day}>{shortDay(day)}</time>
          </>
        )}
      </span>
    </li>
  );
}
