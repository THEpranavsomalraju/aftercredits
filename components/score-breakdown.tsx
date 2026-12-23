"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  EVERYONE_HIGH_MIN_RATING,
  EVERYONE_LOW_MAX_RATING,
  EVERYONE_MIN_RATINGS,
} from "@/lib/config";
import { formatCount, formatScore } from "@/lib/format";
import {
  followedAverage,
  formatShare,
  hasEnoughRatings,
  scoreFigures,
  shapeMeaning,
  totalRatings,
  type FollowedRating,
  type ScoreBreakdown,
} from "@/lib/scores/breakdown";
import { logsOfFilm, yourRating, type FilmRef } from "@/lib/logs/mine";
import { useMyLogs } from "@/lib/logs/use-my-logs";

type ScoreBreakdownButtonProps = {
  filmTitle: string;
  /** Which film this is, so the person's own rating of it can be marked on the chart. */
  film: FilmRef;
  breakdown: ScoreBreakdown;
  /** What the button says to a screen reader: the score, and that pressing it shows the ratings behind it. */
  label: string;
  className?: string;
  /** What the button shows: the Everyone score, or the words that stand in for it. */
  children: ReactNode;
};

// The panel is a window in the middle of a wide screen, and a sheet rising from the bottom edge of a phone.
// It sits inside the score in the page, so it sets its own type and does not take the score's large size.
const panelClass =
  "m-auto max-h-[calc(100%-32px)] w-[min(600px,calc(100%-24px))] overflow-auto rounded-dialog border border-line " +
  "bg-bg p-[22px] text-left text-base leading-[1.55] font-normal tracking-normal text-ink backdrop:bg-backdrop " +
  "max-[479px]:mb-0 max-[479px]:w-full max-[479px]:max-w-full max-[479px]:rounded-b-none " +
  "max-[479px]:border-x-0 max-[479px]:border-b-0 max-[479px]:px-4";

/**
 * The Everyone score as a button. Pressing it opens a closer look at the ratings behind the score:
 * a chart of how many sit at each half star, and a few figures with a plain line on what each means.
 *
 * The panel is the browser's own <dialog>, like components/dialog.tsx: it keeps keyboard focus inside
 * while open, closes with Escape, and hands focus back to this button.
 */
export function ScoreBreakdownButton({ filmTitle, film, breakdown, label, className, children }: ScoreBreakdownButtonProps) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // Keep the browser's dialog in step with `open`.
  useEffect(() => {
    const dialog = panel.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <>
      <button type="button" aria-label={label} aria-haspopup="dialog" onClick={() => setOpen(true)} className={className}>
        {children}
      </button>
      <dialog ref={panel} onClose={() => setOpen(false)} aria-labelledby={titleId} className={panelClass}>
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="pt-2 text-xl leading-tight font-semibold text-balance">
            How people rated {filmTitle}
          </h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="min-h-11 min-w-11 flex-none cursor-pointer px-1 text-soft"
          >
            Close
          </button>
        </div>
        {/* Drawn only while open, so the bars grow each time the panel opens. */}
        {open && <Breakdown filmTitle={filmTitle} film={film} breakdown={breakdown} />}
      </dialog>
    </>
  );
}

/**
 * The breakdown with the "You" mark taken from the person's own logs (lib/logs/store.ts) once they
 * have any. The rating the server sent belongs to the stand-in log, so it shows only while they have none.
 */
function useOwnRating(breakdown: ScoreBreakdown, film: FilmRef): ScoreBreakdown {
  const { logs, own, ready } = useMyLogs();
  if (!ready) return { ...breakdown, yours: undefined };
  if (!own) return breakdown;
  return { ...breakdown, yours: yourRating(logsOfFilm(logs, film)) ?? undefined };
}

function Breakdown(props: { filmTitle: string; film: FilmRef; breakdown: ScoreBreakdown }) {
  const { filmTitle } = props;
  const breakdown = useOwnRating(props.breakdown, props.film);
  if (!hasEnoughRatings(breakdown.ratings)) {
    const total = totalRatings(breakdown.ratings);
    return (
      <p className="mt-3 max-w-[46ch] text-soft text-pretty">
        Not enough ratings yet. The Everyone score and its chart show once {EVERYONE_MIN_RATINGS} people have rated
        and reviewed this film. So far {total === 1 ? "1 person has" : `${formatCount(total)} people have`}.
      </p>
    );
  }

  const figures = scoreFigures(breakdown.ratings);

  return (
    <>
      <RatingChart filmTitle={filmTitle} breakdown={breakdown} />
      <dl className="mt-6 grid border-t border-line min-[480px]:grid-cols-2 min-[480px]:gap-x-8">
        <Figure label="Ratings" value={formatCount(figures.total)}>
          The Everyone score is a plain average of these: one rating per person, only ratings with a published
          review, and nothing weighted.
        </Figure>
        <Figure label="Middle rating" value={String(figures.median)} small>
          Half rated it this or higher, and half this or lower.
        </Figure>
        {/* Too few ratings have no shape to put a word to, so the figure is left out. */}
        {figures.shape && (
          <Figure label="How split" value={figures.shape.word} wide>
            {shapeMeaning(figures.shape)}
          </Figure>
        )}
        <Figure label={`Gave ${EVERYONE_HIGH_MIN_RATING} or more`} value={formatShare(figures.highShare)}>
          The share of ratings at the very top.
        </Figure>
        <Figure label={`Gave ${EVERYONE_LOW_MAX_RATING} or less`} value={formatShare(figures.lowShare)}>
          The share of ratings at the very bottom.
        </Figure>
        <Figure label="Did not finish" value={formatCount(breakdown.didNotFinish)}>
          People who logged it as stopped before the end, for any reason. Their ratings are not in the score.
        </Figure>
        <Figure label="Watched more than once" value={formatCount(breakdown.watchedAgain)}>
          People who logged it on more than one day, whatever they made of it.
        </Figure>
      </dl>
    </>
  );
}

type FigureProps = {
  label: string;
  value: string;
  /** Takes the full width of the panel. */
  wide?: boolean;
  /** Sets the figure smaller, for one that matters less than the rest. */
  small?: boolean;
  children: ReactNode;
};

/** One figure: what it is, the figure itself, and a plain line on what it means. */
function Figure({ label, value, wide = false, small = false, children }: FigureProps) {
  return (
    <div className={`border-b border-line py-3 ${wide ? "min-[480px]:col-span-2" : ""}`}>
      <dt className="text-sm text-soft">{label}</dt>
      <dd>
        <span className={`block font-semibold tabular-nums ${small ? "text-base" : "text-xl leading-snug"}`}>{value}</span>
        <span className="block max-w-[58ch] text-sm text-soft text-pretty">{children}</span>
      </dd>
    </div>
  );
}

// The room one mark takes beside a bar: the mark and the gap before it.
const MARK_WIDTH_PX = 22;

/**
 * The chart, set as a table: one row for each half star, the highest first, with a gray bar,
 * the number of ratings and their share. Being a real table, it is also the text version for screen readers.
 */
function RatingChart({ filmTitle, breakdown }: { filmTitle: string; breakdown: ScoreBreakdown }) {
  const { ratings, yours, following } = breakdown;
  const total = totalRatings(ratings);
  const most = Math.max(...ratings.map(({ count }) => count));
  const highestFirst = [...ratings].sort((a, b) => b.rating - a.rating);

  const marksAt = (rating: number) => following.filter((person) => person.rating === rating);
  // Every bar leaves the same room at its end, enough for the row with the most marks.
  const mostMarks = Math.max(...ratings.map(({ rating }) => marksAt(rating).length + (rating === yours ? 1 : 0)));
  const markRoom = mostMarks * MARK_WIDTH_PX;
  const followedScore = followedAverage(following);

  return (
    <>
      <table className="mt-4 w-full border-collapse text-sm tabular-nums">
        <caption className="sr-only">How many ratings {filmTitle} has at each half star</caption>
        <thead>
          <tr className="text-soft">
            <th scope="col" className="pr-3 pb-1.5 text-left font-normal">
              Stars
            </th>
            <th scope="col" className="w-full pb-1.5">
              <span className="sr-only">Who rated it this</span>
            </th>
            <th scope="col" className="pb-1.5 pl-3 text-right font-normal">
              Ratings
            </th>
            <th scope="col" className="pb-1.5 pl-3 text-right font-normal">
              Share
            </th>
          </tr>
        </thead>
        <tbody>
          {highestFirst.map(({ rating, count }) => {
            const mine = rating === yours;
            const people = marksAt(rating);
            return (
              <tr key={rating} className="border-t border-line">
                <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                  {rating}
                </th>
                <td className="py-1.5">
                  <span className="flex h-[18px] items-center">
                    {count > 0 && (
                      <span
                        aria-hidden="true"
                        className="h-2.5 min-w-px origin-left animate-[grow_0.45s_ease-out_both] rounded-[1px] bg-everyone"
                        style={{ width: `calc((100% - ${markRoom}px) * ${count / most})` }}
                      />
                    )}
                    {mine && (
                      <>
                        {/* The person's own rating: a mark in the accent color at the end of its bar. */}
                        <span aria-hidden="true" className="ml-1 h-[18px] w-1 flex-none rounded-[1px] bg-accent" />
                        <span className="sr-only">Your rating. </span>
                      </>
                    )}
                    {people.map((person) => (
                      <InitialMark key={person.name} person={person} inRow />
                    ))}
                  </span>
                </td>
                <td className="py-1.5 pl-3 text-right">{formatCount(count)}</td>
                <td className="py-1.5 pl-3 text-right whitespace-nowrap text-soft">{formatShare(count / total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {(yours !== undefined || following.length > 0) && (
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {yours !== undefined && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-[18px] w-1 rounded-[1px] bg-accent" />
              <span>
                You: <span className="font-semibold tabular-nums">{yours}</span>
              </span>
            </span>
          )}
          {followedScore !== null && (
            // An average of other people's ratings is gray, like the Everyone score. Only the person's own mark has the accent.
            <span>
              People you follow:{" "}
              <span className="font-semibold text-everyone tabular-nums">{formatScore(followedScore)}</span> average
              from {following.length === 1 ? "1 person" : `${formatCount(following.length)} people`}
            </span>
          )}
          {following.map((person) => (
            <span key={person.name} className="inline-flex items-center gap-1.5 text-soft">
              <InitialMark person={person} />
              <span>
                {person.name}: <span className="tabular-nums">{person.rating}</span>
              </span>
            </span>
          ))}
        </p>
      )}
    </>
  );
}

/** A person the viewer follows, as a small circle with their initial, the way the home page shows people. */
function InitialMark({ person, inRow = false }: { person: FollowedRating; inRow?: boolean }) {
  return (
    <>
      <span
        aria-hidden="true"
        className={`grid size-[18px] flex-none place-items-center rounded-full text-[11px] leading-none font-bold text-bg ${inRow ? "ml-1" : ""}`}
        style={{ background: person.color }}
      >
        {person.name.charAt(0).toUpperCase()}
      </span>
      {/* In the chart the name is read out. Under the chart it is written beside the mark. */}
      {inRow && <span className="sr-only">Rated by {person.name}. </span>}
    </>
  );
}
