import Link from "next/link";
import type { CSSProperties } from "react";
import type { Route } from "next";
import { Poster } from "@/components/poster";
import { ReviewInPlace } from "@/components/review-in-place";
import { ReviewSeen } from "@/components/review-seen";
import { readReview, words } from "@/components/review-words";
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
  /**
   * True on a page a signed-out visitor gets (#297). The film's page and the review's own page need an account,
   * so nothing links to them: the title is text, and "Read review" opens the rest of the words where they stand.
   */
  inPlace?: boolean;
};

/**
 * A review shown away from its film page: the poster, who wrote it, and the
 * first four lines, with when and how it was seen and a link to read the rest.
 */
export function ReviewPreview({ review, film, byline = true, inPlace = false }: ReviewPreviewProps) {
  const filmPage = inPlace ? undefined : (`/films/${film.id}` as Route);

  return (
    <article
      className="grid grid-cols-[82px_minmax(0,1fr)] gap-x-[18px] border-b border-line py-[22px]"
      // Stars take the film's own color.
      style={film.accent ? ({ "--accent": film.accent } as CSSProperties) : undefined}
    >
      <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="120px" href={filmPage} />
      <div>
        <h3 className="font-semibold">
          {filmPage ? (
            <Link href={filmPage} className="hover:underline">
              {film.title}
            </Link>
          ) : (
            film.title
          )} <span className="font-normal text-soft">{film.year}</span>
        </h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          {byline && <PersonName name={review.author} hasPage={review.authorHasPage} className="font-bold" />}
          {review.rating !== undefined && <Stars rating={review.rating} />}
        </p>
        <ReviewSeen review={review} className="mt-0.5" />
        {inPlace ? (
          <ReviewInPlace review={review} />
        ) : (
          <>
            <ReviewText review={review} className={`${words} line-clamp-4`} />
            <p className="flex flex-wrap items-center gap-x-[18px] text-sm">
              <Link href={`/reviews/${review.id}` as Route} className={readReview}>
                Read review
              </Link>
            </p>
          </>
        )}
      </div>
    </article>
  );
}
