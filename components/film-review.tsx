import { Avatar } from "@/components/avatar";
import { Stars } from "@/components/star-rating";
import type { Review } from "@/lib/films/types";
import { formatCount } from "@/lib/format";

/** One full review on a film page: who wrote it, their rating, and every word. */
export function FilmReview({ review, authorColor }: { review: Review; authorColor?: string }) {
  return (
    <article className="grid grid-cols-[36px_minmax(0,1fr)] gap-x-3.5 border-b border-line py-[22px]">
      <Avatar name={review.author} color={authorColor} />
      <div>
        <p className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1">
          <b>{review.author}</b>
          <Stars rating={review.rating} />
        </p>
        {/* Review text is always rendered as text, never as HTML. */}
        <p className="mt-1.5 max-w-[65ch] font-read text-[17px] leading-[1.6] text-pretty [overflow-wrap:anywhere]">
          {review.text}
        </p>
        <p className="mt-2 text-sm text-soft tabular-nums">
          {formatCount(review.helpfulCount)}&nbsp;found this helpful
        </p>
      </div>
    </article>
  );
}
