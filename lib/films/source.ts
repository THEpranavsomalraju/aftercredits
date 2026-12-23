import { databaseConfigured } from "@/lib/db";
import { isLiveSite } from "@/lib/env";
import { demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { openFilm } from "./database";
import { MORE_FROM_WRITER_COUNT } from "@/lib/config";
import { moreFromWriter, moreLikeThis, reviewsOf } from "./detail";
import { getDevFilms } from "./dev";
import type { Reader } from "@/lib/people/reader";
import { getReader } from "@/lib/people/source";
import { getTmdbFilm, tmdbIdOf } from "./tmdb-film";
import type { Film, Person, Review } from "./types";

/**
 * The development films: real ones from TMDB when there is a token, the demo's made-up ones when there is
 * not, on laptops and preview links only. They carry the made-up scores and reviews, so the live site gets
 * none of them. Looking for a film does not go through here: see findFilms in lib/films/search.ts.
 */
async function allFilms(): Promise<Film[]> {
  return isLiveSite() ? [] : getDevFilms();
}

/**
 * One film, or null when there is no film with that id.
 *
 * An id of "tmdb-" and a TMDB id names a film that is not in the development catalogue: the films a
 * person brought from another place are known that way. When the catalogue has that very film it is the
 * one given back, so a film has one page. Otherwise it is a real film with no score, never a made-up one,
 * on the live site too.
 *
 * Such a film comes from our database, which saves it the first time somebody opens or logs it. This throws
 * when the film could not be looked up. Where there is no database it comes straight from TMDB.
 */
export async function getFilm(id: string): Promise<Film | null> {
  const films = await allFilms();
  const tmdbId = tmdbIdOf(id);
  const ours = films.find((film) => film.id === id || (tmdbId !== null && film.tmdbId === tmdbId));
  if (ours || tmdbId === null) return ours ?? null;
  if (!databaseConfigured()) return getTmdbFilm(id);
  return (await openFilm(tmdbId))?.film ?? null;
}

export type FilmPage = {
  film: Film;
  reviews: Review[];
  /** The people who wrote those reviews. */
  people: Person[];
  /** Who the reader follows and whose taste is close to theirs, for the order of the reviews. Null when not known. */
  reader: Reader | null;
  moreLikeThis: Film[];
};

/** Everything the film page shows, or null when there is no film with that id. */
export async function getFilmPage(id: string): Promise<FilmPage | null> {
  const films = await allFilms();
  const film = await getFilm(id);
  if (!film) return null;

  const reviews = reviewsOf(demoReviews, film.id);
  const people = demoPeople.filter((person) => reviews.some((review) => review.author === person.name));
  return { film, reviews, people, reader: await getReader(), moreLikeThis: moreLikeThis(films, film) };
}

export type ReviewPage = {
  review: Review;
  film: Film;
  /** The person who wrote it, when we know them. */
  author: Person | null;
  /** Every review of the film, this one included, newest first. */
  filmReviews: Review[];
  /** Who the reader follows and whose taste is close to theirs, for the order of those reviews. Null when not known. */
  reader: Reader | null;
  /** A few more reviews by the same writer, each with its film, newest first. */
  moreFromWriter: { review: Review; film: Film }[];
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
    filmReviews: reviewsOf(demoReviews, film.id),
    reader: await getReader(),
    moreFromWriter: moreFromWriter(demoReviews, review, MORE_FROM_WRITER_COUNT).flatMap((other) => {
      const otherFilm = films.find((one) => one.id === other.filmId);
      return otherFilm ? [{ review: other, film: otherFilm }] : [];
    }),
  };
}
