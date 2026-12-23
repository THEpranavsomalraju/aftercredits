"use client";

import { useState } from "react";
import type { Review } from "@/lib/films/types";
import { SPOILER_NOTICE } from "@/lib/reviews";

type ReviewTextProps = {
  review: Pick<Review, "author" | "text" | "spoilers">;
  /** How the words look in this spot: size, line height, how many lines. */
  className: string;
  /** The space around the covered line, so it sits where the words would. */
  coverClassName?: string;
};

/**
 * The words of a review. When the writer said it gives away the plot, a short
 * line stands in for them until the reader asks to see them. The words are
 * not put on the page at all before that, so nobody reads them by accident.
 */
export function ReviewText({ review, className, coverClassName = "" }: ReviewTextProps) {
  const [revealed, setRevealed] = useState(false);

  if (review.spoilers && !revealed) {
    return (
      <p className={`flex flex-wrap items-center gap-x-3 text-sm text-soft ${coverClassName}`}>
        <span>{SPOILER_NOTICE}</span>
        <button
          type="button"
          onClick={() => setRevealed(true)}
          // The name starts with the words on the button, then says whose review it is.
          aria-label={`Read anyway: review by ${review.author}`}
          className="min-h-11 cursor-pointer text-ink underline decoration-soft underline-offset-4 transition-colors duration-150 ease-out hover:decoration-ink motion-reduce:transition-none"
        >
          Read anyway
        </button>
      </p>
    );
  }

  return (
    // Review text is always rendered as text, never as HTML.
    <p
      className={className}
      // The button is gone once pressed, so the keyboard moves on to the words it showed.
      tabIndex={revealed ? -1 : undefined}
      ref={revealed ? focusOnce : undefined}
    >
      {review.text}
    </p>
  );
}

function focusOnce(words: HTMLParagraphElement | null) {
  words?.focus({ preventScroll: true });
}
