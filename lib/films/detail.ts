import { MORE_LIKE_THIS_COUNT } from "@/lib/config";
import { matchOf, type Reader } from "@/lib/people/reader";
import { shownScoreOf } from "./query";
import type { Film, Review } from "./types";

/**
 * Films to suggest next to one film: the same genre first, then the highest
 * rated. Taste will join this ranking once matching exists.
 */
export function moreLikeThis(all: Film[], film: Film): Film[] {
  return all
    .filter((other) => other.id !== film.id)
    .sort((a, b) => {
      const sameGenre = Number(b.genre === film.genre) - Number(a.genre === film.genre);
      return sameGenre || shownScoreOf(b) - shownScoreOf(a);
    })
    .slice(0, MORE_LIKE_THIS_COUNT);
}

/** Reviews with the most recently watched first. Of two from the same day, the one added later leads. */
export function newestFirst(oldestFirst: Review[]): Review[] {
  return [...oldestFirst].reverse().sort((a, b) => b.watchedOn.localeCompare(a.watchedOn));
}

/** One film's reviews, newest first. */
export function reviewsOf(all: Review[], filmId: string): Review[] {
  return newestFirst(all.filter((review) => review.filmId === filmId));
}

/**
 * One film's reviews in the order this reader gets them: people they follow, then writers whose
 * taste is closest to theirs, then everyone else. Each of the three is newest first, and writers
 * with the same match go newest first too. With no reader, or nobody followed and no match, this
 * is plain newest first.
 *
 * NOTHING ELSE MAY ORDER REVIEWS: not appreciations, not how many people follow the writer.
 */
export function orderForReader(newest: Review[], reader: Reader | null): Review[] {
  if (!reader) return newest;
  const place = (review: Review) => (reader.following.includes(review.author) ? 0 : matchOf(reader, review.author) === null ? 2 : 1);
  // Sorting keeps the order of equals, so newest first survives inside each group.
  return [...newest].sort((a, b) => {
    const [placeA, placeB] = [place(a), place(b)];
    if (placeA !== placeB) return placeA - placeB;
    return placeA === 1 ? (matchOf(reader, b.author) ?? 0) - (matchOf(reader, a.author) ?? 0) : 0;
  });
}
