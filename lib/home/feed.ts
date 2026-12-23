import { HOME_CAROUSEL_SIZE, HOME_REVIEWS_PER_PERSON, HOME_REVIEWS_SHOWN, LOVED_MIN_RATING } from "@/lib/config";
import { newestFirst } from "@/lib/films/detail";
import type { Film, Review } from "@/lib/films/types";

/** A film in the home carousel, with the people who loved it. */
export type LovedFilm = { film: Film; lovedBy: string[] };

/** A review together with the film it is about. */
export type FilmReview = { review: Review; film: Film };

export type HomeFeed = {
  /** False when the viewer follows nobody, so the page shows what everyone loved. */
  followsAnyone: boolean;
  loved: LovedFilm[];
  justWatched: FilmReview[];
  reviews: FilmReview[];
};

/**
 * Builds the home page from films, reviews (oldest first), and the usernames
 * the viewer follows. With no follows, the carousel uses everyone's reviews.
 */
export function buildHomeFeed(films: Film[], reviews: Review[], following: string[]): HomeFeed {
  const filmById = new Map(films.map((film) => [film.id, film]));
  const withFilm = (list: Review[]): FilmReview[] =>
    list.flatMap((review) => {
      const film = filmById.get(review.filmId);
      return film ? [{ review, film }] : [];
    });

  const fromFollowed = reviews.filter((review) => following.includes(review.author));
  const followsAnyone = fromFollowed.length > 0;
  const source = followsAnyone ? fromFollowed : reviews;

  // Carousel: films loved by the most people. Of two loved by as many, the one loved most lately leads.
  const loved = films
    .map((film) => {
      const lovers = source.filter((r) => r.filmId === film.id && r.rating >= LOVED_MIN_RATING);
      return {
        film,
        lovedBy: [...new Set(lovers.map((r) => r.author))],
        lastLoved: lovers.reduce((latest, r) => (r.watchedOn > latest ? r.watchedOn : latest), ""),
      };
    })
    .filter((entry) => entry.lovedBy.length > 0)
    .sort((a, b) => b.lovedBy.length - a.lovedBy.length || b.lastLoved.localeCompare(a.lastLoved))
    .slice(0, HOME_CAROUSEL_SIZE)
    .map(({ film, lovedBy }) => ({ film, lovedBy }));

  // Friends just watched: newest first, each film once.
  const seen = new Set<string>();
  const latestPerFilm = [...fromFollowed].reverse().filter((review) => {
    if (seen.has(review.filmId)) return false;
    seen.add(review.filmId);
    return true;
  });

  // Reviews: newest first, with a cap per person so one account cannot fill the list.
  const shownPerPerson = new Map<string, number>();
  const newest = newestFirst(fromFollowed)
    .filter((review) => {
      const shown = shownPerPerson.get(review.author) ?? 0;
      shownPerPerson.set(review.author, shown + 1);
      return shown < HOME_REVIEWS_PER_PERSON;
    })
    .slice(0, HOME_REVIEWS_SHOWN);

  return {
    followsAnyone,
    loved,
    justWatched: withFilm(latestPerFilm),
    reviews: withFilm(newest),
  };
}

/** "marlowe", "marlowe and 1 other", "marlowe and 2 others". */
export function lovedByLine(names: string[]): string {
  if (names.length === 0) return "";
  const others = names.length - 1;
  if (others === 0) return `${names[0]} loved this`;
  return `${names[0]} and ${others} ${others === 1 ? "other" : "others"} loved this`;
}
