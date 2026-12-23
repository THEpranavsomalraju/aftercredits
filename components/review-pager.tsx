"use client";

import { ArrowLeftIcon, ArrowRightIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { useEffect, useMemo } from "react";
import { reviewPartClass, wordsLinkClass } from "@/components/review-layout";
import { Stars } from "@/components/star-rating";
import { neighbours, orderForReader } from "@/lib/films/detail";
import type { Reader } from "@/lib/people/reader";
import { useWritersNotForMe } from "@/lib/responses/use-responses";

export type PagerReview = {
  id: string;
  author: string;
  /** Missing when the writer did not finish the film and left it unrated. */
  rating?: number;
  /** The opening words, already safe to show: one that is marked as a spoiler has the short line instead. */
  opening: string;
};

type ReviewPagerProps = {
  film: { id: string; title: string };
  /** The film's reviews, newest first. From the database, the first page of them. */
  reviews: PagerReview[];
  /** How many reviews the film has, this one included. */
  count: number;
  /** The review on screen. */
  current: string;
  /** Who the reader follows and whose taste is close to theirs. Null when that is not known. */
  reader: Reader | null;
};

const addressOf = (review: PagerReview) => `/reviews/${review.id}` as Route;

/**
 * The reviews either side of this one, in the order the film page gives this reader (see
 * orderForReader), and a way back to all of them. The left and right arrow keys go to them too.
 */
export function ReviewPager({ film, reviews, count, current, reader }: ReviewPagerProps) {
  const router = useRouter();
  const notForMe = useWritersNotForMe();
  const { previous, next } = useMemo(
    () => neighbours(orderForReader(reviews, reader, notForMe), current),
    [reviews, reader, notForMe, current],
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      // Not while the person is typing or choosing, and not under an open window.
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("textarea, input, select, [contenteditable], [role='tablist']")) return;
      if (document.querySelector("dialog[open]")) return;

      const to = event.key === "ArrowLeft" ? previous : event.key === "ArrowRight" ? next : null;
      if (to) router.push(addressOf(to));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previous, next, router]);

  const label = `Other reviews of ${film.title}`;

  return (
    <section aria-label={label} className={reviewPartClass}>
      {(previous || next) && (
        <nav aria-label={label} className="mb-[18px] grid grid-cols-2 gap-4">
          {previous && <PagerLink review={previous} direction="previous" />}
          {next && <PagerLink review={next} direction="next" />}
        </nav>
      )}
      <p>
        <Link href={`/films/${film.id}` as Route} className={wordsLinkClass}>
          {count > 1 ? `All reviews of ${film.title}` : `Go to ${film.title}`}
        </Link>
      </p>
    </section>
  );
}

function PagerLink({ review, direction }: { review: PagerReview; direction: "previous" | "next" }) {
  const words = direction === "previous" ? "Previous review" : "Next review";

  return (
    <Link
      href={addressOf(review)}
      aria-keyshortcuts={direction === "previous" ? "ArrowLeft" : "ArrowRight"}
      className={`group block py-0.5 ${direction === "next" ? "col-start-2" : ""}`}
    >
      <span className="flex items-center gap-2 text-sm text-soft">
        {direction === "previous" && <ArrowLeftIcon aria-hidden="true" className="size-3.5" />}
        {words}
        {direction === "next" && <ArrowRightIcon aria-hidden="true" className="size-3.5" />}
      </span>
      <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-semibold">
        <span className="underline-offset-4 wrap-anywhere group-hover:underline">{review.author}</span>
        {review.rating !== undefined && (
          <span className="text-sm">
            <Stars rating={review.rating} />
          </span>
        )}
      </span>
      {/* Review text is always rendered as text, never as HTML. */}
      <span className="mt-1 line-clamp-2 font-read leading-[1.45] text-soft [overflow-wrap:anywhere]">{review.opening}</span>
    </Link>
  );
}
