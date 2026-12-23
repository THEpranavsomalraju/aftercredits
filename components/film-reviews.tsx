"use client";

import { useMemo, useState } from "react";
import { FilmReview, OwnFilmReview } from "@/components/film-review";
import type { SaidTotals } from "@/lib/appreciations/model";
import { orderForReader } from "@/lib/films/detail";
import type { Person, Review } from "@/lib/films/types";
import { formatCount } from "@/lib/format";
import { logsOfFilm, rewatchIds, type FilmRef, type MyLog } from "@/lib/logs/mine";
import { useMyLogs } from "@/lib/logs/use-my-logs";
import type { Reader } from "@/lib/people/reader";
import { canPublish, isLongerReview } from "@/lib/reviews";

type FilmReviewsProps = {
  film: FilmRef;
  /** The film's reviews, newest first. */
  reviews: Review[];
  /** The people who wrote them. Their colors fill the avatars. */
  people: Person[];
  /** Who the reader follows and whose taste is close to theirs. Null when that is not known. */
  reader: Reader | null;
  /** The stand-in log's entries for this film (see getStandInLogs). */
  standIn: MyLog[];
  /** What readers said about the reader's own reviews, by log id. */
  said: Record<string, SaidTotals>;
};

/** Can other people read what this log says? Only a full review that is neither private nor kept back. */
const isPublished = (log: MyLog) => !log.onlyMe && !log.unpublished && canPublish(log.text);

/**
 * The reviews on a film page. The reader's own review is on top. The rest come in the order
 * made for them (see orderForReader), and "Newest" switches to plain newest first.
 * When some are longer and some are not, a quiet choice lets a person read only the longer ones.
 */
export function FilmReviews({ film, reviews, people, reader, standIn, said }: FilmReviewsProps) {
  const [longerOnly, setLongerOnly] = useState(false);
  const [newestFirst, setNewestFirst] = useState(false);

  const { logs } = useMyLogs(standIn);
  const mine = useMemo(() => logsOfFilm(logs, film), [logs, film]);
  const own = mine.find(isPublished);

  const forReader = useMemo(() => orderForReader(reviews, reader), [reviews, reader]);
  // With nobody followed and no match, both orders are the same, and the switch would do nothing.
  const hasOrders = forReader.some((review, at) => review !== reviews[at]);
  const ordered = hasOrders && !newestFirst ? forReader : reviews;

  const longer = reviews.filter((review) => isLongerReview(review.text));
  // With no longer reviews, or nothing but longer reviews, both choices would show the same list.
  const hasChoice = longer.length > 0 && longer.length < reviews.length;
  const shown = hasChoice && longerOnly ? ordered.filter((review) => isLongerReview(review.text)) : ordered;

  const colorOf = (name: string) => people.find((person) => person.name === name)?.color;

  if (!own && reviews.length === 0) return <p className="max-w-[46ch] py-[22px] text-soft">No reviews yet</p>;

  return (
    <>
      {(hasChoice || hasOrders) && (
        <div className="flex justify-between gap-5 border-b border-line">
          {hasChoice && (
            <div role="group" aria-label="Which reviews to show" className="flex gap-5">
              <Choice label="All" count={reviews.length} pressed={!longerOnly} onPress={() => setLongerOnly(false)} />
              <Choice label="Longer" count={longer.length} pressed={longerOnly} onPress={() => setLongerOnly(true)} />
            </div>
          )}
          {hasOrders && (
            <span className="ml-auto flex">
              <Choice label="Newest" pressed={newestFirst} onPress={() => setNewestFirst(!newestFirst)} />
            </span>
          )}
        </div>
      )}
      {own && <OwnFilmReview log={own} rewatch={rewatchIds(mine).has(own.id)} said={said[own.id]} />}
      {shown.map((review) => (
        <FilmReview key={review.id} review={review} authorColor={colorOf(review.author)} />
      ))}
    </>
  );
}

type ChoiceProps = {
  label: string;
  /** How many reviews this choice shows, when it says. */
  count?: number;
  pressed: boolean;
  onPress: () => void;
};

// The weight is the same pressed or not, so the row does not shift when the choice changes.
function Choice({ label, count, pressed, onPress }: ChoiceProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onPress}
      className={`min-h-11 min-w-11 cursor-pointer text-sm underline-offset-4 transition-colors duration-150 ease-out hover:text-ink motion-reduce:transition-none ${
        pressed ? "text-ink underline decoration-ink" : "text-soft"
      }`}
    >
      {label}
      {count !== undefined && <span className="tabular-nums"> {formatCount(count)}</span>}
    </button>
  );
}
