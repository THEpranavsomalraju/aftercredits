import { connection } from "next/server";
import { cache } from "react";
import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import type { Film, ShownReview } from "@/lib/films/types";
import { idSchema } from "@/lib/logs/wire";
import { countPublicReviews, publicReviewsOf, reviewFor } from "./saved";
import { toShownReview } from "./shown";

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

export type SavedFilmReviews = {
  /** The first page, newest first. */
  reviews: ShownReview[];
  /** What to ask /api/v1/films/:filmId/reviews for the next page with. Null when there is none. */
  next: string | null;
};

/** The first page of a film's reviews from the database, as the person reading may read them. */
export async function getSavedFilmReviews(film: { tmdbId: number }): Promise<SavedFilmReviews> {
  const reader = await readerId();
  if (reader === null) return { reviews: [], next: null };

  const page = await publicReviewsOf(film.tmdbId, reader);
  return { reviews: page.reviews.map(toShownReview), next: page.next };
}

export type SavedReview = {
  review: ShownReview;
  /** The TMDB id of the film it is about. */
  tmdbId: number;
  /** How many reviews of that film the person reading may read, this one included. */
  filmReviewCount: number;
};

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
  return { review, tmdbId, filmReviewCount: await countPublicReviews(tmdbId, reader) };
});
