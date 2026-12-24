"use client";

import { useState } from "react";
import { readReview, words } from "@/components/review-words";
import { ReviewText } from "@/components/spoiler-cover";
import type { ShownReview } from "@/lib/films/types";

/**
 * A review's words where its own page cannot be opened: on the public page a signed-out visitor gets (#297).
 * The first four lines, and "Read review" shows the rest in the same place. A review that fits in four lines has
 * no button. One marked as a spoiler stays covered until the reader asks, as everywhere else.
 */
export function ReviewInPlace({ review }: { review: Pick<ShownReview, "author" | "text" | "spoilers"> }) {
  const [whole, setWhole] = useState(false);

  return (
    <ReviewText
      review={review}
      className={`${words} ${whole ? "" : "line-clamp-4"}`}
      after={
        !whole && (
          // Drawn only once the words are, so it can measure them.
          <p ref={hideUnlessCut} className="flex text-sm">
            <button
              type="button"
              onClick={(event) => {
                // The button is gone once pressed, so the keyboard moves on to the words it showed.
                const shown = event.currentTarget.parentElement?.previousElementSibling;
                if (shown instanceof HTMLElement) {
                  shown.tabIndex = -1;
                  shown.focus({ preventScroll: true });
                }
                setWhole(true);
              }}
              // The name starts with the words on the button, then says whose review it is.
              aria-label={`Read review by ${review.author}`}
              className={readReview}
            >
              Read review
            </button>
          </p>
        )
      }
    />
  );
}

/** Hides the line with the button when the words above it are all there, with nothing cut off. */
function hideUnlessCut(line: HTMLParagraphElement | null) {
  const shown = line?.previousElementSibling;
  if (line && shown) line.hidden = shown.scrollHeight <= shown.clientHeight + 1;
}
