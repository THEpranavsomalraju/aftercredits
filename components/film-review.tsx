import Link from "next/link";
import type { Route } from "next";
import { Avatar } from "@/components/avatar";
import { ReviewText } from "@/components/spoiler-cover";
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
        <ReviewText
          review={review}
          className="mt-1.5 max-w-[65ch] font-read text-[17px] leading-[1.6] text-pretty [overflow-wrap:anywhere]"
        />
        <p className="flex flex-wrap items-center gap-x-[18px] text-sm">
          <span className="text-soft tabular-nums">{formatCount(review.helpfulCount)}&nbsp;found this helpful</span>
          <Link
            href={`/reviews/${review.id}` as Route}
            className="flex min-h-11 items-center text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink hover:decoration-ink"
          >
            Open review
          </Link>
        </p>
      </div>
    </article>
  );
}
