import { MORE_LIKE_THIS_COUNT } from "@/lib/config";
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

/** One film's reviews, most helpful first. Taste match will lead this order once matching exists. */
export function reviewsOf(all: Review[], filmId: string): Review[] {
  return all.filter((review) => review.filmId === filmId).sort((a, b) => b.helpfulCount - a.helpfulCount);
}
