import { MORE_LIKE_THIS_COUNT } from "@/lib/config";
import { matchOf, type Reader } from "@/lib/people/reader";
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
      return sameGenre || b.everyoneScore - a.everyoneScore;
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
 * taste is closest to theirs, then everyone else, and last of all the writers they pressed
 * "Not for me" on (`notForMe`, see lib/responses), followed or not. Each group is newest first, and
 * writers with the same match go newest first too. With no reader, or nobody followed and no
 * match, and nobody marked, this is plain newest first.
 *
 * NOTHING ELSE MAY ORDER REVIEWS: not thanks, not how many people follow the writer.
 */
export function orderForReader<T extends { author: string }>(newest: T[], reader: Reader | null, notForMe: readonly string[] = []): T[] {
  if (!reader && notForMe.length === 0) return newest;
  const place = (review: T) => {
    if (notForMe.includes(review.author)) return 3;
    if (reader?.following.includes(review.author)) return 0;
    return matchOf(reader, review.author) === null ? 2 : 1;
  };
  // Sorting keeps the order of equals, so newest first survives inside each group.
  return [...newest].sort((a, b) => {
    const [placeA, placeB] = [place(a), place(b)];
    if (placeA !== placeB) return placeA - placeB;
    return placeA === 1 ? (matchOf(reader, b.author) ?? 0) - (matchOf(reader, a.author) ?? 0) : 0;
  });
}

/**
 * Any list of reviews with the writers this reader pressed "Not for me" on moved to the end.
 * Everything else keeps its order. With nobody marked, or none of them here, it is the very same list.
 */
export function notForMeLast<T>(items: T[], writerOf: (item: T) => string, notForMe: readonly string[]): T[] {
  if (!items.some((item) => notForMe.includes(writerOf(item)))) return items;
  return [...items.filter((item) => !notForMe.includes(writerOf(item))), ...items.filter((item) => notForMe.includes(writerOf(item)))];
}

/** The reviews either side of one in a list, or null where the list ends. Both are null when it is not in the list. */
export function neighbours<T extends { id: string }>(ordered: T[], id: string): { previous: T | null; next: T | null } {
  const at = ordered.findIndex((one) => one.id === id);
  if (at === -1) return { previous: null, next: null };
  return { previous: ordered[at - 1] ?? null, next: ordered[at + 1] ?? null };
}

/** Up to `count` other reviews by the writer of this one, newest first. `all` is oldest first. */
export function moreFromWriter(all: Review[], review: Pick<Review, "id" | "author">, count: number): Review[] {
  return newestFirst(all.filter((other) => other.author === review.author && other.id !== review.id)).slice(0, count);
}
