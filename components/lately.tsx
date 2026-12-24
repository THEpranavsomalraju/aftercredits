"use client";

import type { Route } from "next";
import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { Button } from "@/components/button";
import { PersonName } from "@/components/person-name";
import { Poster } from "@/components/poster";
import { Stars } from "@/components/star-rating";
import { ask, refusal } from "@/lib/api/ask";
import { formatWeekday } from "@/lib/format";
import { latelyAnswerSchema, type Watch } from "@/lib/people/shown";

type LatelyProps = {
  /** The first page of watches, as the server read them for this reader, and what to ask for the rest with. */
  start: { watches: Watch[]; next: string | null };
  /** The username "Lately" is narrowed to, when it is. */
  by?: string;
  /** True when the people have pages to open. The demo's made-up people have none. */
  real: boolean;
  /** The year it is, so a day in it is written without one. */
  thisYear: number;
};

const NOT_LOADED = "More didn’t load. Try again.";

/** The watches under the day they were watched on, in the order they came: newest day first. */
function byDay(watches: Watch[]): { day: string; watches: Watch[] }[] {
  const days: { day: string; watches: Watch[] }[] = [];
  for (const watch of watches) {
    const day = watch.watchedOn ?? "";
    const last = days[days.length - 1];
    if (last?.day === day) last.watches.push(watch);
    else days.push({ day, watches: [watch] });
  }
  return days;
}

/**
 * "Lately" on the People page: what the people a reader follows watched, under the day they watched it, newest
 * first, with "Show more" for the next page (GET /api/v1/people/lately). Each watch has the film, who watched it,
 * their rating, and the first line of what they wrote with a link to the whole review.
 *
 * Only what the server sent is drawn, and it sends nobody's private logs or reviews (lib/people/lately.ts).
 */
export function Lately({ start, by, real, thisYear }: LatelyProps) {
  const [watches, setWatches] = useState(start.watches);
  const [next, setNext] = useState(start.next);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function showMore() {
    if (next === null) return;
    setLoading(true);
    setProblem(null);
    const asked = new URLSearchParams({ after: next, ...(by !== undefined && { by }) });
    const answer = await ask("GET", `/api/v1/people/lately?${asked}`);
    setLoading(false);
    const page = answer.answered && answer.ok ? latelyAnswerSchema.safeParse(answer.body) : null;
    if (!page?.success) return setProblem((answer.answered && refusal(answer.body)) || NOT_LOADED);
    // A watch can move onto the next page while this one is read, so one already shown is not shown twice.
    setWatches((shown) => [...shown, ...page.data.watches.filter((one) => !shown.some((other) => other.id === one.id))]);
    setNext(page.data.next);
  }

  if (watches.length === 0) return <p className="text-soft">Nothing lately.</p>;

  return (
    <>
      {byDay(watches).map(({ day, watches: watched }) => (
        <div key={day} className="mt-6 first:mt-0">
          <h3 className="border-b border-line pb-2 text-sm text-soft">
            <time dateTime={day}>{formatWeekday(day, thisYear)}</time>
          </h3>
          <ul>
            {watched.map((watch) => (
              <WatchRow key={watch.id} watch={watch} real={real} />
            ))}
          </ul>
        </div>
      ))}
      {problem && (
        <p role="alert" className="mt-3 text-sm text-soft">
          {problem}
        </p>
      )}
      {next !== null && (
        <div className="mt-4">
          <Button variant="quiet" disabled={loading} onClick={() => void showMore()}>
            Show more
          </Button>
        </div>
      )}
    </>
  );
}

/** One watch: the poster, the film and its year, who watched it and their rating, and the opening of what they wrote. */
export function WatchRow({ watch, real, children }: { watch: Watch; real: boolean; children?: React.ReactNode }) {
  const { film, by } = watch;
  const filmPage = `/films/${film.filmId}` as Route;

  return (
    <li
      className="grid grid-cols-[48px_minmax(0,1fr)] gap-x-4 border-b border-line py-3.5"
      // Stars take the film's own color, when we know it.
      style={film.accent ? ({ "--accent": film.accent } as CSSProperties) : undefined}
    >
      <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="96px" href={filmPage} />
      <div className="min-w-0">
        <div className="flex items-start gap-x-4">
          <div className="min-w-0 flex-1">
            <p className="leading-snug font-semibold wrap-anywhere">
              <Link href={filmPage} className="rounded-xs hover:underline">
                {film.title}
              </Link>{" "}
              <span className="font-normal text-soft tabular-nums">{film.year}</span>
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-sm">
              <PersonName name={real ? by.username : by.displayName} label={by.displayName} hasPage={real} />
              {watch.rating !== undefined ? <Stars rating={watch.rating} /> : <span className="text-soft">{watch.didNotFinish ? "Did not finish" : "Not rated"}</span>}
              {watch.rewatch && <span className="text-soft">Rewatch</span>}
            </p>
          </div>
          {children}
        </div>
        {/* Review text is always drawn as text, never as HTML. A review marked as a spoiler sends no words. */}
        {watch.opening && <p className="mt-1.5 line-clamp-2 max-w-[65ch] font-read text-[17px] leading-[1.6] text-pretty wrap-anywhere">{watch.opening}</p>}
        {watch.reviewed && (
          <p className="text-sm">
            <Link
              href={`/reviews/${watch.id}` as Route}
              className="inline-flex min-h-11 items-center text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink pointer-fine:min-h-8"
            >
              Read review
              <span className="sr-only">
                {" "}
                of {film.title} by {by.displayName}
              </span>
            </Link>
          </p>
        )}
      </div>
    </li>
  );
}
