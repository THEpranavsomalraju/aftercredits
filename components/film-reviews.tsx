"use client";

import { useState } from "react";
import { FilmReview } from "@/components/film-review";
import type { Person, Review } from "@/lib/films/types";
import { formatCount } from "@/lib/format";
import { isLongerReview } from "@/lib/reviews";

type FilmReviewsProps = {
  /** One film's reviews, already in the order to show them. */
  reviews: Review[];
  /** The people who wrote them. Their colors fill the avatars. */
  people: Person[];
};

/**
 * The reviews on a film page. When some of them are longer and some are not,
 * a quiet choice above the list lets a person read only the longer ones.
 * It is a reading aid: the order of the reviews never changes.
 */
export function FilmReviews({ reviews, people }: FilmReviewsProps) {
  const [longerOnly, setLongerOnly] = useState(false);

  const longer = reviews.filter((review) => isLongerReview(review.text));
  // With no longer reviews, or nothing but longer reviews, both choices would show the same list.
  const hasChoice = longer.length > 0 && longer.length < reviews.length;
  const shown = hasChoice && longerOnly ? longer : reviews;

  const colorOf = (name: string) => people.find((person) => person.name === name)?.color;

  return (
    <>
      {hasChoice && (
        <div role="group" aria-label="Which reviews to show" className="flex gap-5 border-b border-line">
          <Choice label="All" count={reviews.length} pressed={!longerOnly} onPress={() => setLongerOnly(false)} />
          <Choice label="Longer" count={longer.length} pressed={longerOnly} onPress={() => setLongerOnly(true)} />
        </div>
      )}
      {shown.map((review) => (
        <FilmReview key={review.id} review={review} authorColor={colorOf(review.author)} />
      ))}
    </>
  );
}

type ChoiceProps = {
  label: string;
  /** How many reviews this choice shows. */
  count: number;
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
      {label} <span className="tabular-nums">{formatCount(count)}</span>
    </button>
  );
}
