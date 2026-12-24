import Link from "next/link";
import type { CSSProperties } from "react";
import type { Route } from "next";
import { Poster } from "@/components/poster";
import { ReviewSeen } from "@/components/review-seen";
import { ReviewText } from "@/components/spoiler-cover";
import { Stars } from "@/components/star-rating";
import { PersonName } from "@/components/person-name";
import type { ShownReview } from "@/lib/films/types";

type ReviewPreviewProps = {
  review: ShownReview;
  /** The little of the film that is drawn. */
  film: { id: string; title: string; year?: number; poster?: string; accent?: string };
  /** False on the writer's own profile, where every review is theirs and their name leads the page. */
  byline?: boolean;
};

/**
 * A review shown away from its film page: the poster, who wrote it, and the
 * first four lines, with when and how it was seen and a link to read the rest.
 */
export function ReviewPreview({ review, film, byline = true }: ReviewPreviewProps) {
  const filmPage = `/films/${film.id}` as Route;

  return (
    <article
      className="grid grid-cols-[82px_minmax(0,1fr)] gap-x-[18px] border-b border-line py-[22px]"
      // Stars take the film's own color.
      style={film.accent ? ({ "--accent": film.accent } as CSSProperties) : undefined}
    >
      <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="120px" href={filmPage} />
      <div>
        <h3 className="font-semibold">
          <Link href={filmPage} className="hover:underline">
            {film.title}
          </Link> <span className="font-normal text-soft">{film.year}</span>
        </h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          {byline && <PersonName name={review.author} hasPage={review.authorHasPage} className="font-bold" />}
          {review.rating !== undefined && <Stars rating={review.rating} />}
        </p>
        <ReviewSeen review={review} className="mt-0.5" />
        <ReviewText
          review={review}
          className="mt-1.5 mb-1.5 line-clamp-4 max-w-[65ch] font-read text-[17px] leading-[1.6] text-pretty [overflow-wrap:anywhere]"
        />
        <p className="flex flex-wrap items-center gap-x-[18px] text-sm">
          <Link href={`/reviews/${review.id}` as Route} className="flex min-h-11 items-center underline decoration-soft underline-offset-4 transition-colors duration-150 ease-out hover:decoration-ink">
            Read review
          </Link>
        </p>
      </div>
    </article>
  );
}
