import { databaseConfigured } from "@/lib/db";
import { isLiveSite } from "@/lib/env";
import { demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { openFilm } from "./database";
import { MORE_FROM_WRITER_COUNT } from "@/lib/config";
import { moreFromWriter, reviewsOf } from "./detail";
import { getDevFilms } from "./dev";
import type { Reader } from "@/lib/people/reader";
import { getReader } from "@/lib/people/source";
import { getSavedFilmReviews, getSavedReview, reviewsAreSaved, type ReviewedFilm, type SavedFilmReviews } from "@/lib/reviews/source";
import type { ReviewTab } from "@/lib/reviews/wire";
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
  /** The film's reviews. From the database they are the first page, in the reader's order. Made-up ones are newest first. */
  reviews: ShownReview[];
  /** What to ask for the reviews after those with, where they come from the database and there are more. */
  moreReviews?: string | null;
  /** The first page of the same reviews newest first, where they come from the database and that is another order. See SavedFilmReviews. */
  newestReviews?: SavedFilmReviews["newest"];
  /** The film's Thoughts tab (#44), where reviews come from the database and the film has any. See SavedFilmReviews. */
  thoughts?: SavedFilmReviews["thoughts"];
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
  // The database has already put them in the reader's order (lib/reviews/saved.ts), so no reader orders them here.
  if (reviewsAreSaved(film)) {
    const saved = await getSavedFilmReviews(film);
    return { film, reviews: saved.reviews.reviews, moreReviews: saved.reviews.next, newestReviews: saved.newest, thoughts: saved.thoughts, people: [], reader: null };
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
  /** The tab the review sits in on its film's page (#44). A made-up review is always in Reviews. */
  tab: ReviewTab;
  /** How many reviews that tab of the film has, this one included. */
  filmReviewCount: number;
  /** That tab's reviews, this one included, newest first. From the database, the first page of them. */
  filmReviews: ShownReview[];
  /** Who the reader follows and whose taste is close to theirs, for the order of those reviews. Null when not known. */
  reader: Reader | null;
  /** A few more reviews by the same writer, each with its film, newest first. */
  moreFromWriter: { review: ShownReview; film: ReviewedFilm }[];
};

/** One review with its film, or null when there is no review with that id. */
export async function getReviewPage(id: string): Promise<ReviewPage | null> {
  // A review in the database goes by its log's id, which no made-up review has.
  if (databaseConfigured()) {
    const saved = await getSavedReview(id);
    const film = saved && (await getFilm(`tmdb-${saved.tmdbId}`));
    // The film's reviews come from the database in the reader's order already, so no reader orders them here.
    if (saved && film) {
      const { review, tab, filmReviewCount, filmReviews, moreFromWriter } = saved;
      return { review, film, author: null, tab, filmReviewCount, filmReviews, reader: null, moreFromWriter };
    }
  }

  const films = await allFilms();
  const review = demoReviews.find((one) => one.id === id);
  const film = review && films.find((one) => one.id === review.filmId);
  if (!review || !film) return null;

  return {
    review,
    film,
    author: demoPeople.find((person) => person.name === review.author) ?? null,
    tab: "reviews",
    filmReviewCount: reviewsOf(demoReviews, film.id).length,
    filmReviews: reviewsOf(demoReviews, film.id),
    reader: await getReader(),
    moreFromWriter: moreFromWriter(demoReviews, review, MORE_FROM_WRITER_COUNT).flatMap((other) => {
      const otherFilm = films.find((one) => one.id === other.filmId);
      return otherFilm ? [{ review: other, film: otherFilm }] : [];
    }),
  };
}
