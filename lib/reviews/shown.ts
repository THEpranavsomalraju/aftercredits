import type { ShownReview } from "@/lib/films/types";
import type { PublicReview } from "./wire";

/**
 * A review from the database as the pages draw a review. The writer goes by their username, as the demo's
 * writers do. Nothing is added: every field is one the routes already gave.
 */
export function toShownReview(review: PublicReview): ShownReview {
  return {
    id: review.id,
    filmId: review.filmId,
    author: review.author.username,
    // Only the writer reads a review while they have no username, and nobody without one has a profile.
    ...(review.author.username !== "" && { authorHasPage: true }),
    ...(review.author.picture !== undefined && { authorPicture: review.author.picture }),
    ...(review.followed && { followed: true }),
    ...(review.rating !== undefined && { rating: review.rating }),
    text: review.text,
    ...(review.spoilers && { spoilers: true }),
    ...(review.watchedOn !== undefined && { watchedOn: review.watchedOn }),
    ...(review.howWatched !== undefined && { howWatched: review.howWatched }),
    ...(review.cut !== undefined && { cut: review.cut }),
    ...(review.versionNote !== undefined && { versionNote: review.versionNote }),
    ...(review.where !== undefined && { where: review.where }),
    ...(review.rewatch && { rewatch: true }),
    ...(review.didNotFinish && { didNotFinish: true }),
  };
}
