import { isLiveSite } from "@/lib/env";
import { demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { genresOf, queryFilms, type FilmQuery, type FilmResults } from "./query";
import { moreLikeThis, reviewsOf } from "./detail";
import { getDevFilms } from "./dev";
import type { Film, Person, Review } from "./types";

/**
 * Where pages get their films.
 *
 * For now this is the development films (real ones from TMDB when there is a
 * token, the demo's made-up ones when there is not), on laptops and preview
 * links only. The live site gets an empty list, because made-up films and
 * scores must never ship as real content. The Films API (#15) replaces the inside of this file, and the
 * pages that call it stay the same.
 */
async function allFilms(): Promise<Film[]> {
  return isLiveSite() ? [] : getDevFilms();
}

export async function listFilms(query: FilmQuery): Promise<FilmResults & { genres: string[] }> {
  const films = await allFilms();
  return { ...queryFilms(films, query), genres: genresOf(films) };
}

/** One film, or null when there is no film with that id. */
export async function getFilm(id: string): Promise<Film | null> {
  const films = await allFilms();
  return films.find((film) => film.id === id) ?? null;
}

export type FilmPage = {
  film: Film;
  reviews: Review[];
  /** The people who wrote those reviews. */
  people: Person[];
  moreLikeThis: Film[];
};

/** Everything the film page shows, or null when there is no film with that id. */
export async function getFilmPage(id: string): Promise<FilmPage | null> {
  const films = await allFilms();
  const film = films.find((one) => one.id === id);
  if (!film) return null;

  const reviews = reviewsOf(demoReviews, id);
  const people = demoPeople.filter((person) => reviews.some((review) => review.author === person.name));
  return { film, reviews, people, moreLikeThis: moreLikeThis(films, film) };
}

export type ReviewPage = {
  review: Review;
  film: Film;
  /** The person who wrote it, when we know them. */
  author: Person | null;
  /** How many reviews the film has, this one included. */
  filmReviewCount: number;
};

/** One review with its film, or null when there is no review with that id. */
export async function getReviewPage(id: string): Promise<ReviewPage | null> {
  const films = await allFilms();
  const review = demoReviews.find((one) => one.id === id);
  const film = review && films.find((one) => one.id === review.filmId);
  if (!review || !film) return null;

  return {
    review,
    film,
    author: demoPeople.find((person) => person.name === review.author) ?? null,
    filmReviewCount: reviewsOf(demoReviews, film.id).length,
  };
}
