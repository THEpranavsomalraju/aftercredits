import { PEOPLE_RECENT_FILMS } from "@/lib/config";
import type { Film, Person, Review } from "@/lib/films/types";
import type { FilmReview } from "@/lib/home/feed";

/** One person on the People page, with what their reviews add up to. */
export type Reviewer = {
  person: Person;
  reviewCount: number;
  /** Helpful votes across all of their reviews. */
  helpfulCount: number;
  /** Their most helpful review. The page shows its opening words. */
  mostHelpful: FilmReview;
  /** The films they reviewed last, newest first, each with their review of it. */
  recent: FilmReview[];
};

/**
 * Builds the People page from people, films, and reviews (oldest first).
 *
 * People are ranked by the Helpful votes on their reviews. On a tie, the
 * person who wrote more reviews comes first, then names go in alphabetical order.
 * A person with no reviews is left out, because there is nothing to judge them by.
 * A review of a film we do not know is ignored, because it cannot be shown.
 */
export function buildReviewers(people: Person[], films: Film[], reviews: Review[]): Reviewer[] {
  const filmById = new Map(films.map((film) => [film.id, film]));
  const shownReviews: FilmReview[] = reviews.flatMap((review) => {
    const film = filmById.get(review.filmId);
    return film ? [{ review, film }] : [];
  });

  const reviewers = people.flatMap((person): Reviewer[] => {
    const theirs = shownReviews.filter((entry) => entry.review.author === person.name);
    if (theirs.length === 0) return [];

    // Sorting keeps the order of equals, so of two equally helpful reviews the older one wins.
    const [mostHelpful] = [...theirs].sort((a, b) => b.review.helpfulCount - a.review.helpfulCount);

    return [
      {
        person,
        reviewCount: theirs.length,
        helpfulCount: theirs.reduce((sum, entry) => sum + entry.review.helpfulCount, 0),
        mostHelpful,
        recent: newestPerFilm(theirs).slice(0, PEOPLE_RECENT_FILMS),
      },
    ];
  });

  return reviewers.sort(
    (a, b) =>
      b.helpfulCount - a.helpfulCount ||
      b.reviewCount - a.reviewCount ||
      a.person.name.localeCompare(b.person.name),
  );
}

/** Newest first, each film once. A person who reviewed a film twice shows their latest review of it. */
function newestPerFilm(oldestFirst: FilmReview[]): FilmReview[] {
  const seen = new Set<string>();
  return [...oldestFirst].reverse().filter(({ film }) => {
    if (seen.has(film.id)) return false;
    seen.add(film.id);
    return true;
  });
}

/** "1 review, found helpful 1 time" or "3 reviews, found helpful 512 times". */
export function reviewerFacts(reviewCount: number, helpfulCount: number): string {
  const reviews = `${reviewCount.toLocaleString("en-US")} ${reviewCount === 1 ? "review" : "reviews"}`;
  if (helpfulCount === 0) return reviews;
  return `${reviews}, found helpful ${helpfulCount.toLocaleString("en-US")} ${helpfulCount === 1 ? "time" : "times"}`;
}
