import { PEOPLE_CLOSE_SHOWN, PEOPLE_RECENT_FILMS } from "@/lib/config";
import type { Film, Person, Review } from "@/lib/films/types";
import type { FilmReview } from "@/lib/home/feed";
import { matchOf, type Reader } from "./reader";

/** One person on the People page. */
export type PersonRow = {
  person: Person;
  /** The reader's match with them as a percent, or null when there is none. */
  match: number | null;
  /** Their newest review. Null when they have written none we can show. */
  latest: FilmReview | null;
  /** The films they reviewed last, newest first, each with their review of it. */
  recent: FilmReview[];
};

/**
 * Everyone the People page could show, from people, films, and reviews (oldest first).
 * A review of a film we do not know is ignored, because it cannot be shown.
 * The order means nothing here: peopleSections decides who is listed and where.
 */
export function buildPeople(people: Person[], films: Film[], reviews: Review[], reader: Reader | null): PersonRow[] {
  const filmById = new Map(films.map((film) => [film.id, film]));
  const shownReviews: FilmReview[] = reviews.flatMap((review) => {
    const film = filmById.get(review.filmId);
    return film ? [{ review, film }] : [];
  });

  return people.map((person) => {
    const theirs = newestPerFilm(shownReviews.filter((entry) => entry.review.author === person.name));
    return {
      person,
      match: matchOf(reader, person.name),
      latest: theirs[0] ?? null,
      recent: theirs.slice(0, PEOPLE_RECENT_FILMS),
    };
  });
}

/** Newest first, each film once. A person who reviewed a film twice shows their latest review of it. */
function newestPerFilm(oldestFirst: FilmReview[]): FilmReview[] {
  const seen = new Set<string>();
  return [...oldestFirst]
    .reverse()
    .sort((a, b) => b.review.watchedOn.localeCompare(a.review.watchedOn))
    .filter(({ film }) => {
      if (seen.has(film.id)) return false;
      seen.add(film.id);
      return true;
    });
}

export type PeopleSections = {
  /** The people the reader follows, whoever watched something most lately first. */
  following: PersonRow[];
  /** People they do not follow whose taste is close to theirs, closest first. Only people with a match. */
  close: PersonRow[];
};

/**
 * The two lists on the People page. Names break every tie, in alphabetical order.
 *
 * NOTHING HERE MAY RANK PEOPLE BY VOTES, APPRECIATIONS, FOLLOWERS OR HOW MUCH THEY WROTE.
 */
export function peopleSections(rows: PersonRow[], following: string[]): PeopleSections {
  const byName = (a: PersonRow, b: PersonRow) => a.person.name.localeCompare(b.person.name);
  const lastActive = (row: PersonRow) => row.latest?.review.watchedOn ?? "";

  return {
    following: rows
      .filter((row) => following.includes(row.person.name))
      .sort((a, b) => lastActive(b).localeCompare(lastActive(a)) || byName(a, b)),
    close: rows
      .filter((row) => !following.includes(row.person.name) && row.match !== null)
      .sort((a, b) => (b.match ?? 0) - (a.match ?? 0) || byName(a, b))
      .slice(0, PEOPLE_CLOSE_SHOWN),
  };
}
