import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { Route } from "next";
import { Poster } from "@/components/poster";
import { Stars } from "@/components/star-rating";

// The review screen's frame, shared by a published review (app/(app)/reviews/[id]/page.tsx) and
// the person's own (components/my-review.tsx). The poster is the only picture: large and in view
// beside the words on a wide screen, small above them on a phone.

const frameClass =
  "mx-auto grid w-full max-w-[1120px] items-start gap-y-[30px] px-4 pt-3 pb-[120px] " +
  "min-[861px]:grid-cols-[340px_minmax(0,1fr)] min-[861px]:gap-x-[84px] min-[861px]:pt-9";

const filmClass =
  "grid grid-cols-[148px_minmax(0,1fr)] items-end gap-x-[18px] min-[861px]:sticky min-[861px]:top-7 min-[861px]:block";

/** The words of a review on its own screen. Never under 19px, so a phone reads it without zooming. */
export const reviewWordsClass =
  "mt-7 font-read text-[19px] leading-[1.65] text-pretty whitespace-pre-line [overflow-wrap:anywhere] min-[861px]:text-[clamp(19px,1.5vw,21px)]";

/** A part of the review screen under the words, with a line above it. */
export const reviewPartClass = "mt-11 border-t border-line pt-7";

/** A link set as words, the way the site sets its quiet controls. */
export const wordsLinkClass =
  "inline-flex min-h-11 items-center rounded-xs text-[15px] underline decoration-soft underline-offset-4 transition-colors duration-150 ease-out hover:decoration-ink";

type ReviewFilm = {
  title: string;
  year?: number;
  director?: string;
  poster?: string;
  accent?: string;
  /** The film's page, when it has one. */
  href?: string;
};

type ReviewLayoutProps = {
  film: ReviewFilm;
  /** Under the film's name: what the reader did with this film, or can do. */
  underFilm?: ReactNode;
  /** The review itself. */
  children: ReactNode;
};

export function ReviewLayout({ film, underFilm, children }: ReviewLayoutProps) {
  const credit = [film.year, film.director ? `directed by ${film.director}` : ""].filter(Boolean).join(", ");
  const href = film.href as Route | undefined;

  return (
    <main className={frameClass}>
      <aside aria-label="The film" className={filmClass}>
        <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes="(min-width: 861px) 340px, 148px" href={href} />
        <div className="min-w-0">
          <p className="text-xl leading-tight font-semibold wrap-anywhere min-[861px]:mt-[18px] min-[861px]:text-[22px]">
            {href ? (
              <Link href={href} className="underline-offset-4 hover:underline">
                {film.title}
              </Link>
            ) : (
              film.title
            )}
          </p>
          {credit && <p className="mt-0.5 text-[15px] text-soft">{credit}</p>}
          {underFilm}
        </div>
      </aside>

      <article className="max-w-[664px] min-w-0">{children}</article>
    </main>
  );
}

/** Gray boxes in the same places as the real screen, so nothing jumps when it arrives. */
export function ReviewLoading() {
  return (
    <main aria-busy="true" aria-label="Loading the review" className={frameClass}>
      <div className={filmClass}>
        <div className="aspect-[2/3] rounded-poster bg-raised" />
      </div>
      <div className="max-w-[664px]">
        <div className="h-[46px] w-52 max-w-[70%] rounded-button bg-raised" />
        <div className="mt-[22px] h-60 rounded-button bg-raised" />
      </div>
    </main>
  );
}

export type MoreReview = {
  /** The review's id, which is also its address. */
  id: string;
  film: { title: string; year?: number; poster?: string; accent?: string };
  rating?: number;
  /** The opening words, already safe to show: one that is marked as a spoiler has the short line instead. */
  opening: string;
};

/** A few more reviews by the same writer, each opening its own screen. Nothing is drawn when there are none. */
export function MoreReviews({ heading, reviews }: { heading: string; reviews: MoreReview[] }) {
  if (reviews.length === 0) return null;

  return (
    <section aria-labelledby="more-reviews" className={reviewPartClass}>
      <h2 id="more-reviews" className="text-lg leading-tight font-semibold">
        {heading}
      </h2>
      <ul className="mt-4 grid gap-[18px]">
        {reviews.map(({ id, film, rating, opening }) => (
          // Stars take the film's own color.
          <li key={id} style={film.accent ? ({ "--accent": film.accent } as CSSProperties) : undefined}>
            <Link href={`/reviews/${id}` as Route} className="group grid grid-cols-[56px_minmax(0,1fr)] items-start gap-x-4">
              <Poster title={film.title} src={film.poster} color={film.accent} sizes="56px" decorative />
              <span>
                <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-semibold">
                  <span className="underline-offset-4 group-hover:underline">{film.title}</span>
                  {film.year !== undefined && <span className="text-sm font-normal text-soft">{film.year}</span>}
                  {rating !== undefined && (
                    <span className="text-sm">
                      <Stars rating={rating} />
                    </span>
                  )}
                </span>
                {/* Review text is always rendered as text, never as HTML. */}
                <span className="mt-[3px] line-clamp-2 font-read leading-[1.45] text-soft [overflow-wrap:anywhere]">{opening}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
