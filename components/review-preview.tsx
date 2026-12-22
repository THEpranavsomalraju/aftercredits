import Link from "next/link";
import type { CSSProperties } from "react";
import type { Route } from "next";
import { Poster } from "@/components/poster";
import { ReviewText } from "@/components/spoiler-cover";
import { Stars } from "@/components/star-rating";
import { formatCount } from "@/lib/format";
import type { FilmReview } from "@/lib/home/feed";

/**
 * A review shown away from its film page: the poster, who wrote it, and the
 * first four lines, with a link to read the rest.
 */
export function ReviewPreview({ review, film }: FilmReview) {
  const filmPage = `/films/${film.id}` as Route;

  return (
    <article
      className="grid grid-cols-[82px_minmax(0,1fr)] gap-x-[18px] border-b border-line py-[22px]"
      // Stars take the film's own color.
      style={{ "--accent": film.accent } as CSSProperties}
    >
      <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="120px" href={filmPage} />
      <div>
        <h3 className="font-semibold">
          <Link href={filmPage} className="hover:underline">
            {film.title}
          </Link> <span className="font-normal text-soft">{film.year}</span>
        </h3>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <b>{review.author}</b>
          <Stars rating={review.rating} />
        </p>
        <ReviewText
          review={review}
          className="mt-1.5 mb-1.5 line-clamp-4 max-w-[65ch] font-read text-[17px] leading-[1.6] text-pretty [overflow-wrap:anywhere]"
        />
        <p className="flex flex-wrap items-center gap-x-[18px] text-sm">
          <Link href={`/reviews/${review.id}` as Route} className="flex min-h-11 items-center underline decoration-soft underline-offset-4 transition-colors duration-150 ease-out hover:decoration-ink">
            Read full review
          </Link>
          <span className="text-soft tabular-nums">{formatCount(review.helpfulCount)}&nbsp;found this helpful</span>
        </p>
      </div>
    </article>
  );
}
