import { DEFAULT_ACCENT } from "@/lib/config";

// From a person's logs to the films their "You on film" card is printed from. One log is one viewing, so a film
// seen three times is three logs and one film here. A plain function of its rows: nothing is read or looked up.

/** One viewing, as the card reads it. It never carries who the film was seen with, or where. */
export type CardLog = {
  /** The row of the film in our films table. */
  filmId: string;
  rating: number | null;
  /** The day it was watched, as year-month-day. Null when the file it came in did not say. */
  watchedOn: string | null;
  /** True when the person said this viewing was not their first. */
  rewatch: boolean;
  didNotFinish: boolean;
  /** True when only the person can see this log. */
  onlyMe: boolean;
  /** When the log was made and last changed, as moments: "2026-12-22T19:30:00.000Z". */
  loggedAt: string;
  changedAt: string;
};

/** What we hold about one film that the card can use. */
export type CardFilmFacts = {
  id: string;
  title: string;
  year: number | null;
  /** The colour read from the poster. Null when the film has no poster, or it has not been read yet. */
  accent: string | null;
  /** Wikidata's word on the film's colour: "Colour", "Black and white", "Colour and black and white". Null when we have none. */
  colour: string | null;
  directors: string[];
  cinematographers: string[];
  countries: string[];
  /** Where the poster is on TMDB's image server: "/abc.jpg". Missing or null when the film has none we know of. */
  posterPath?: string | null;
};

/** One film in a person's log, with what they made of it. */
export type LoggedFilm = {
  id: string;
  title: string;
  year: number;
  /** The rating of their newest rated viewing. Null when they never rated it. */
  rating: number | null;
  /** How many times they have seen it, as far as their log says. */
  views: number;
  /** The poster's colour. "none" when the poster has no colour in it, and null when it has not been read. */
  poster: string | "none" | null;
  /** True for a film in black and white, false for one in colour or in both, null when we do not know. */
  blackAndWhite: boolean | null;
  /** Where the poster is on TMDB's image server: "/abc.jpg". Null when there is none. */
  posterPath: string | null;
  directors: string[];
  cinematographers: string[];
  countries: string[];
  /** The first and the newest day they watched it. Null when no log of it has a day. */
  firstWatched: string | null;
  lastWatched: string | null;
  /** The newest moment any of its logs was made or changed. */
  changedAt: string;
};

/** A poster's place on TMDB's image server: one file name and nothing else, so it can only ever name a picture there. */
const POSTER_PATH = /^\/[A-Za-z0-9_-]+\.(jpg|png)$/;

/**
 * Who the card is for. "owner" is the person themself, and every log counts. "still" is the picture they can save
 * and pass on: a private log is left out of it as if it had never been made, so a film they only logged privately
 * is not in the picture, in its count, or in anything the picture says.
 */
export type CardAudience = "owner" | "still";

/**
 * The films of a log, one for each film with a finished viewing and a release year.
 * A viewing they did not finish does not count: it has no say in the rating and is not a time seen.
 */
export function filmsFromLogs(logs: CardLog[], facts: CardFilmFacts[], audience: CardAudience): LoggedFilm[] {
  const byFilm = new Map<string, CardLog[]>();
  for (const log of logs) {
    if (log.didNotFinish) continue;
    if (audience === "still" && log.onlyMe) continue;
    const viewings = byFilm.get(log.filmId);
    if (viewings) viewings.push(log);
    else byFilm.set(log.filmId, [log]);
  }

  const films: LoggedFilm[] = [];
  for (const film of facts) {
    const viewings = byFilm.get(film.id);
    if (!viewings || film.year === null) continue;
    // Oldest first. A viewing with no day goes by when its log was made.
    const inOrder = [...viewings].sort((a, b) => whenOf(a).localeCompare(whenOf(b)) || a.loggedAt.localeCompare(b.loggedAt));
    const rated = inOrder.filter((log) => log.rating !== null);
    const days = inOrder.flatMap((log) => log.watchedOn ?? []).sort();
    films.push({
      id: film.id,
      title: film.title,
      year: film.year,
      rating: rated.length > 0 ? rated[rated.length - 1].rating : null,
      // A first log marked as a rewatch means one viewing before it that was never logged.
      views: inOrder.length + (inOrder[0].rewatch ? 1 : 0),
      poster: film.accent === null ? null : film.accent.toLowerCase() === DEFAULT_ACCENT ? "none" : film.accent,
      blackAndWhite: film.colour === null || film.colour === "" ? null : film.colour === "Black and white",
      posterPath: film.posterPath && POSTER_PATH.test(film.posterPath) ? film.posterPath : null,
      directors: film.directors,
      cinematographers: film.cinematographers,
      countries: film.countries,
      firstWatched: days[0] ?? null,
      lastWatched: days[days.length - 1] ?? null,
      changedAt: inOrder.map((log) => log.changedAt).sort().pop() ?? "",
    });
  }
  return films;
}

/** The day of a viewing, or the day its log was made when it has none. */
function whenOf(log: CardLog): string {
  return log.watchedOn ?? log.loggedAt.slice(0, 10);
}
