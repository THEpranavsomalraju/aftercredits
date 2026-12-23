import { databaseConfigured } from "@/lib/db";
import { isLiveSite } from "@/lib/env";
import { demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { openFilm } from "./database";
import { reviewsOf } from "./detail";
import { getDevFilms } from "./dev";
import type { Reader } from "@/lib/people/reader";
import { getReader } from "@/lib/people/source";
import { getSavedFilmReviews, getSavedReview, reviewsAreSaved } from "@/lib/reviews/source";
import { withSavedScore } from "@/lib/scores/saved";
import { getTmdbFilm, tmdbIdOf } from "./tmdb-film";
import type { Film, Person, ShownReview } from "./types";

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
 * one given back, so a film has one page. Otherwise it is a real film, never a made-up one, on the live site too.
 *
 * Such a film comes from our database, which saves it the first time somebody opens or logs it. This throws
 * when the film could not be looked up. Where there is no database it comes straight from TMDB.
 *
 * Where there is a database, the film's Everyone score and its number of ratings are worked out from the ratings
 * people gave it here (withSavedScore). Everywhere else they are 0, from no ratings.
 */
export async function getFilm(id: string): Promise<Film | null> {
  const films = await allFilms();
  const tmdbId = tmdbIdOf(id);
  const ours = films.find((film) => film.id === id || (tmdbId !== null && film.tmdbId === tmdbId));
  if (ours) return withSavedScore(ours);
  if (tmdbId === null) return null;
  if (!databaseConfigured()) return getTmdbFilm(id);
  const saved = (await openFilm(tmdbId))?.film;
  return saved ? withSavedScore(saved) : null;
}

export type FilmPage = {
  film: Film;
  reviews: ShownReview[];
  /** What to ask for the reviews after those with, where they come from the database and there are more. */
  moreReviews?: string | null;
  /** The people who wrote those reviews. */
  people: Person[];
  /** Who the reader follows and whose taste is close to theirs, for the order of the reviews. Null when not known. */
  reader: Reader | null;
};

/** Everything the film page shows, or null when there is no film with that id. */
export async function getFilmPage(id: string): Promise<FilmPage | null> {
  const film = await getFilm(id);
  if (!film) return null;

  // With a database, a real film shows the reviews people saved and never a made-up one (lib/reviews/source.ts).
  // They come newest first. Follows and matches are not in the database yet (#31, #51), so no reader orders them.
  if (reviewsAreSaved(film)) {
    const saved = await getSavedFilmReviews(film);
    return { film, reviews: saved.reviews, moreReviews: saved.next, people: [], reader: null };
  }

  const reviews = reviewsOf(demoReviews, film.id);
  const people = demoPeople.filter((person) => reviews.some((review) => review.author === person.name));
  return { film, reviews, people, reader: await getReader() };
}

export type ReviewPage = {
  review: ShownReview;
  film: Film;
  /** The person who wrote it, when we know them. */
  author: Person | null;
  /** How many reviews the film has, this one included. */
  filmReviewCount: number;
};

/** One review with its film, or null when there is no review with that id. */
export async function getReviewPage(id: string): Promise<ReviewPage | null> {
  // A review in the database goes by its log's id, which no made-up review has.
  if (databaseConfigured()) {
    const saved = await getSavedReview(id);
    const film = saved && (await getFilm(`tmdb-${saved.tmdbId}`));
    if (saved && film) return { review: saved.review, film, author: null, filmReviewCount: saved.filmReviewCount };
  }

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
