"use client";

import { useMemo, useState } from "react";
import { FilmReview, OwnFilmReview } from "@/components/film-review";
import { orderForReader } from "@/lib/films/detail";
import type { Person, Review } from "@/lib/films/types";
import { logsOfFilm, rewatchIds, type FilmRef, type MyLog } from "@/lib/logs/mine";
import { useMyLogs } from "@/lib/logs/use-my-logs";
import type { Reader } from "@/lib/people/reader";
import { showsThanksReceived } from "@/lib/responses/model";
import { useWritersNotForMe } from "@/lib/responses/use-responses";
import { canPublish } from "@/lib/reviews";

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
  /** Who thanked the reader for their own reviews, by log id. */
  thanks: Record<string, string[]>;
};

/** Can other people read what this log says? Only a review that is neither private nor kept back. */
const isPublished = (log: MyLog) => !log.onlyMe && !log.unpublished && canPublish(log.text);

/**
 * The reviews on a film page. The reader's own review is on top. The rest come in the order
 * made for them (see orderForReader), with the writers they pressed “Not for me” on last, and "Newest" switches to plain newest first.
 */
export function FilmReviews({ film, reviews, people, reader, standIn, thanks }: FilmReviewsProps) {
  const [newestFirst, setNewestFirst] = useState(false);

  const { logs, own: ownLogs } = useMyLogs(standIn);
  const mine = useMemo(() => logsOfFilm(logs, film), [logs, film]);
  const own = mine.find(isPublished);

  const notForMe = useWritersNotForMe();
  const forReader = useMemo(() => orderForReader(reviews, reader, notForMe), [reviews, reader, notForMe]);
  // With nobody followed, no match and nobody marked, both orders are the same, and the switch would do nothing.
  const hasOrders = forReader.some((review, at) => review !== reviews[at]);
  const ordered = hasOrders && !newestFirst ? forReader : reviews;

  const colorOf = (name: string) => people.find((person) => person.name === name)?.color;

  if (!own && reviews.length === 0) return <p className="max-w-[46ch] py-[22px] text-soft">No reviews yet</p>;

  return (
    <>
      {hasOrders && (
        <div className="flex justify-end border-b border-line">
          <Choice label="Newest" pressed={newestFirst} onPress={() => setNewestFirst(!newestFirst)} />
        </div>
      )}
      {own && <OwnFilmReview log={own} rewatch={rewatchIds(mine).has(own.id)} thanks={showsThanksReceived(ownLogs) ? thanks[own.id] : undefined} />}
      {ordered.map((review) => (
        <FilmReview key={review.id} review={review} authorColor={colorOf(review.author)} />
      ))}
    </>
  );
}

type ChoiceProps = { label: string; pressed: boolean; onPress: () => void };

// The weight is the same pressed or not, so the row does not shift when the choice changes.
function Choice({ label, pressed, onPress }: ChoiceProps) {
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
    </button>
  );
}
