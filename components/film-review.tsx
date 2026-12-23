import Link from "next/link";
import type { Route } from "next";
import { Appreciations, WhatReadersSaid } from "@/components/appreciations";
import { Avatar } from "@/components/avatar";
import { ReviewSeen } from "@/components/review-seen";
import { ReviewText } from "@/components/spoiler-cover";
import { Stars } from "@/components/star-rating";
import type { SaidTotals } from "@/lib/appreciations/model";
import type { ShownReview } from "@/lib/films/types";
import type { MyLog } from "@/lib/logs/mine";

const articleClass = "grid grid-cols-[36px_minmax(0,1fr)] gap-x-3.5 border-b border-line py-[22px]";
const wordsClass = "mt-1.5 max-w-[65ch] font-read text-[17px] leading-[1.6] text-pretty [overflow-wrap:anywhere]";
const readLinkClass =
  "flex min-h-11 items-center text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink hover:decoration-ink";

/** One full review on a film page: who wrote it, their rating, when and how they saw it, and every word. */
export function FilmReview({ review, authorColor }: { review: ShownReview; authorColor?: string }) {
  return (
    <article className={articleClass}>
      <Avatar name={review.author} color={authorColor} />
      <div>
        <p className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1">
          <b>{review.author}</b>
          {review.rating !== undefined && <Stars rating={review.rating} />}
        </p>
        <ReviewSeen review={review} />
        <ReviewText review={review} className={wordsClass} />
        <p className="flex flex-wrap items-center gap-x-[18px] text-sm">
          <Appreciations review={review} />
          <Link href={`/reviews/${review.id}` as Route} className={readLinkClass}>
            Read review
          </Link>
        </p>
      </div>
    </article>
  );
}

type OwnFilmReviewProps = {
  /** One of the reader's own logs, with a published review. */
  log: MyLog;
  rewatch: boolean;
  /** What readers said about it. Only its writer is shown this. */
  said: SaidTotals | undefined;
};

/** The reader's own review, on top of a film's reviews. It has what readers said where the others have the two choices. */
export function OwnFilmReview({ log, rewatch, said }: OwnFilmReviewProps) {
  return (
    <article className={articleClass}>
      <Avatar name="You" />
      <div>
        <p className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1">
          <b>You</b>
          {log.rating !== undefined && <Stars rating={log.rating} />}
        </p>
        <ReviewSeen review={{ ...log, rewatch }} />
        {/* Review text is always rendered as text, never as HTML. */}
        <p className={wordsClass}>{log.text}</p>
        <WhatReadersSaid totals={said} className="mt-2.5" />
        <p className="flex text-sm">
          <Link href={`/reviews/${log.id}` as Route} className={readLinkClass}>
            Read review
          </Link>
        </p>
      </div>
    </article>
  );
}
