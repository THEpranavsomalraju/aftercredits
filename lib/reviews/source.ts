import { connection } from "next/server";
import { cache } from "react";
import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { DEFAULT_ACCENT, TMDB_POSTER_SIZE } from "@/lib/config";
import type { Film, ShownReview } from "@/lib/films/types";
import { idSchema } from "@/lib/logs/wire";
import { tmdbImageUrl } from "@/lib/tmdb/client";
import { countPublicReviews, moreReviewsBy, myThoughtsOf, publicReviewsOf, reviewFor } from "./saved";
import { toShownReview } from "./shown";
import type { ReviewTab } from "./wire";

// What the film page and the review page show of other people's reviews, where they come from the database.
//
// WHICH REVIEWS A PAGE SHOWS. On a copy of the site with no database: the demo's made-up ones, as before. With
// a database: for a film TMDB knows, only the reviews in the database, and never a made-up one beside them.
// A made-up film cannot be logged, so it has no row and no real reviews, and keeps its made-up ones.
//
// Nothing here is kept in a cache: who is reading decides what they get. See lib/reviews/saved.ts.

/** True when this film's reviews are read from the database. */
export function reviewsAreSaved(film: Pick<Film, "tmdbId">): film is { tmdbId: number } {
  return databaseConfigured() && film.tmdbId !== undefined;
}

/** Who is reading, or null when nobody is signed in. Reviews are for signed-in people only, for the beta. */
async function readerId(): Promise<string | null> {
  // Next.js can draw a page before anybody opens it, for a link on screen. It never goes past this line then,
  // so who is reading is only ever asked for a person who opened the page.
  await connection();
  const reader = await requireUser();
  return reader instanceof Response ? null : reader.id;
}

/** The first page of one tab, newest first, and what to ask /api/v1/films/:filmId/reviews for the next page with. Null when there is none. */
export type SavedReviewsPage = { reviews: ShownReview[]; next: string | null };

export type SavedFilmReviews = {
  /** The first page of Reviews. */
  reviews: SavedReviewsPage;
  /**
   * The first page of Thoughts, with how many of each the reader may read, and which of the reader's own reviews
   * of the film sit there. Missing when the film has no Thoughts: its page then has no second tab.
   */
  thoughts?: SavedReviewsPage & { counts: Record<ReviewTab, number>; mine: string[] };
};

const NO_REVIEWS: SavedReviewsPage = { reviews: [], next: null };

/** The first page of each tab of a film's reviews from the database, as the person reading may read them. */
export async function getSavedFilmReviews(film: { tmdbId: number }): Promise<SavedFilmReviews> {
  const reader = await readerId();
  if (reader === null) return { reviews: NO_REVIEWS };

  const firstPage = async (tab: ReviewTab): Promise<SavedReviewsPage> => {
    const page = await publicReviewsOf(film.tmdbId, reader, tab);
    return { reviews: page.reviews.map(toShownReview), next: page.next };
  };
  const [reviews, counts] = await Promise.all([firstPage("reviews"), countPublicReviews(film.tmdbId, reader)]);
  if (counts.thoughts === 0) return { reviews };

  const [thoughts, mine] = await Promise.all([firstPage("thoughts"), myThoughtsOf(film.tmdbId, reader)]);
  return { reviews, thoughts: { ...thoughts, counts, mine } };
}

export type SavedReview = {
  review: ShownReview;
  /** The TMDB id of the film it is about. */
  tmdbId: number;
  /** The tab it sits in on its film's page. */
  tab: ReviewTab;
  /** How many reviews in that tab of that film the person reading may read, this one included. */
  filmReviewCount: number;
  /** The first page of that tab as the person reading may read it, newest first. The review page's previous and next come from it. */
  filmReviews: ShownReview[];
  /** A few more reviews by the same writer that the person reading may read, each with the little of its film a row draws. */
  moreFromWriter: { review: ShownReview; film: ReviewedFilm }[];
};

/** A film as a row naming it draws it. */
export type ReviewedFilm = { title: string; year?: number; poster?: string; accent: string };

/**
 * One review from the database for the review page, or null.
 *
 * Null covers every review the page does not draw this way, and nothing tells them apart: one that does not
 * exist, one the reader may not read, and the reader's own, which their own screen draws from their log
 * (components/my-review.tsx). The page and its title both ask, so the answer is kept for the one request.
 */
export const getSavedReview = cache(async (id: string): Promise<SavedReview | null> => {
  const asked = idSchema.safeParse(id);
  if (!asked.success) return null;
  const reader = await readerId();
  if (reader === null) return null;

  const found = await reviewFor(asked.data, reader);
  if (!found || found.mine) return null;

  const review = toShownReview(found.review);
  const tmdbId = Number(review.filmId.slice("tmdb-".length));
  const { tab } = found;
  const [counts, filmReviews, more] = await Promise.all([
    countPublicReviews(tmdbId, reader),
    publicReviewsOf(tmdbId, reader, tab),
    moreReviewsBy(review.author, review.id, reader),
  ]);
  return {
    review,
    tmdbId,
    tab,
    filmReviewCount: counts[tab],
    filmReviews: filmReviews.reviews.map(toShownReview),
    moreFromWriter: more.map(({ review: other, film }) => ({
      review: toShownReview(other),
      film: {
        title: film.title,
        ...(film.year !== null && { year: film.year }),
        ...(film.posterPath && { poster: tmdbImageUrl(film.posterPath, TMDB_POSTER_SIZE) }),
        accent: film.accentHex ?? DEFAULT_ACCENT,
      },
    })),
  };
});
