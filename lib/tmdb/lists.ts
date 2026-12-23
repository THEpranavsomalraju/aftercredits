import { z } from "zod";
import {
  RUNTIME_LONG_OVER_MINUTES,
  RUNTIME_SHORT_UNDER_MINUTES,
  TMDB_LISTED_MIN_VOTES,
  TMDB_PAGE_SIZE,
  TMDB_RATED_MIN_VOTES,
} from "@/lib/config";

// TMDB's lists of films: a search, a filtered list, what is in cinemas, what is widely watched this week,
// the films one person directed, and the films that go with one film. This file builds the addresses and reads the answers. It asks nothing
// itself, so it can be tested without the network. lib/films/search.ts does the asking.
//
// Every address leaves adult films out where TMDB lets us say so, and every answer is checked for them again.

/** A film as a TMDB list gives it: enough to draw a poster and open the film. */
export type TmdbListedFilm = {
  tmdbId: number;
  title: string;
  year: number;
  posterPath: string | null;
  /** How many people voted on TMDB. It orders a director's films, best known first. Never shown. */
  votes: number;
};

/** One page of a TMDB list. */
export type TmdbFilmPage = {
  films: TmdbListedFilm[];
  /** True when TMDB filled the page, so there may be another one after it. */
  full: boolean;
};

// The parts of a film in a list that we use. Anything else TMDB sends is ignored.
const listedFilmSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  // "1982-06-25". A film with no date cannot be opened (see filmSchema in lib/tmdb/client.ts), so it is not listed.
  release_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  poster_path: z.string().startsWith("/").nullish(),
  adult: z.boolean().optional(),
  vote_count: z.number().optional(),
});

const pageSchema = z.object({ results: z.array(z.unknown()) });

/** One film from a list, or null for an adult film and for one we could not open: no title or no release date. */
function toListedFilm(entry: unknown): TmdbListedFilm | null {
  const film = listedFilmSchema.safeParse(entry);
  if (!film.success || film.data.adult === true) return null;
  return {
    tmdbId: film.data.id,
    title: film.data.title,
    year: Number(film.data.release_date.slice(0, 4)),
    posterPath: film.data.poster_path ?? null,
    votes: film.data.vote_count ?? 0,
  };
}

/** Checks one page of a TMDB list and picks out what we use. Throws when the answer is not a list. */
export function toFilmPage(answer: unknown): TmdbFilmPage {
  const { results } = pageSchema.parse(answer);
  const films = results.flatMap((entry) => toListedFilm(entry) ?? []);
  return { films, full: results.length >= TMDB_PAGE_SIZE };
}

/** A search for films by title. */
export function titleSearchPath(search: string, page: number): string {
  return `/search/movie?${new URLSearchParams({ query: search, include_adult: "false", page: String(page) })}`;
}

/** A search for people by name. */
export function personSearchPath(name: string): string {
  return `/search/person?${new URLSearchParams({ query: name, include_adult: "false" })}`;
}

/** Every film a person worked on. */
export function personFilmsPath(personId: number): string {
  return `/person/${personId}/movie_credits`;
}

/** The films TMDB recommends to people who liked one film, from what its users watch and rate. */
export function recommendedPath(tmdbId: number): string {
  return `/movie/${tmdbId}/recommendations`;
}

/** The films TMDB calls similar to one film, from their genres and keywords. A looser list than the recommended one. */
export function similarPath(tmdbId: number): string {
  return `/movie/${tmdbId}/similar`;
}

/** Films in cinemas now, in every country at once. */
export const NOW_PLAYING_PATH = "/movie/now_playing";

/** The films most people on TMDB looked at this week. */
export const WIDELY_WATCHED_PATH = "/trending/movie/week";

const personPageSchema = z.object({ results: z.array(z.unknown()) });
const personSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  adult: z.boolean().optional(),
  // What TMDB says the person mostly does: "Directing", "Acting".
  known_for_department: z.string().nullish(),
});

/** A person a search found. */
export type TmdbFoundPerson = {
  tmdbId: number;
  name: string;
  /** True when directing is what TMDB knows them for. Others direct too, so this only puts directors first. */
  director: boolean;
};

/** Checks a TMDB person search and picks out the people, in TMDB's order. Throws when the answer is not a list. */
export function toFoundPeople(answer: unknown): TmdbFoundPerson[] {
  return personPageSchema.parse(answer).results.flatMap((entry) => {
    const person = personSchema.safeParse(entry);
    if (!person.success || person.data.adult === true) return [];
    return [{ tmdbId: person.data.id, name: person.data.name, director: person.data.known_for_department === "Directing" }];
  });
}

const creditsSchema = z.object({ crew: z.array(z.unknown()) });
const jobSchema = z.object({ job: z.literal("Director") });

/** The films a person directed, best known first, each once. Throws when the answer is not a person's films. */
export function toDirectedFilms(answer: unknown): TmdbListedFilm[] {
  const directed = new Map<number, TmdbListedFilm>();
  for (const credit of creditsSchema.parse(answer).crew) {
    const film = jobSchema.safeParse(credit).success ? toListedFilm(credit) : null;
    if (film && !directed.has(film.tmdbId)) directed.set(film.tmdbId, film);
  }
  return [...directed.values()].sort((a, b) => b.votes - a.votes);
}

/** What a filtered list is narrowed by. Each is TMDB's own id or code, or missing for no filter. */
export type TmdbFilters = {
  genreId?: number;
  /** A two-letter country code: "FR". */
  country?: string;
  /** A two-letter language code: "fr". */
  language?: string;
  runtime?: "short" | "feature" | "long";
};

/** The orders a list can be in. "seen" is how many people voted, which stands for how widely a film has been seen. */
export type TmdbOrder = "popular" | "seen" | "rated" | "newest" | "title";

/**
 * A filtered and sorted list of films. "today" is a year-month-day date: "Newest" leaves out films that
 * are not out yet.
 */
export function browsePath(filters: TmdbFilters, order: TmdbOrder, today: string, page: number): string {
  const query = new URLSearchParams({ include_adult: "false", include_video: "false", page: String(page) });

  if (order === "popular") query.set("sort_by", "popularity.desc");
  if (order === "seen") query.set("sort_by", "vote_count.desc");
  if (order === "rated") {
    query.set("sort_by", "vote_average.desc");
    query.set("vote_count.gte", String(TMDB_RATED_MIN_VOTES));
  }
  if (order === "newest") {
    query.set("sort_by", "primary_release_date.desc");
    query.set("primary_release_date.lte", today);
    query.set("vote_count.gte", String(TMDB_LISTED_MIN_VOTES));
  }
  if (order === "title") {
    query.set("sort_by", "title.asc");
    query.set("vote_count.gte", String(TMDB_LISTED_MIN_VOTES));
  }

  if (filters.genreId !== undefined) query.set("with_genres", String(filters.genreId));
  if (filters.country) query.set("with_origin_country", filters.country);
  if (filters.language) query.set("with_original_language", filters.language);
  // The same three ranges as runtimeRangeOf in lib/films/query.ts. A film with no known runtime is in none.
  if (filters.runtime === "short") {
    query.set("with_runtime.gte", "1");
    query.set("with_runtime.lte", String(RUNTIME_SHORT_UNDER_MINUTES - 1));
  }
  if (filters.runtime === "feature") {
    query.set("with_runtime.gte", String(RUNTIME_SHORT_UNDER_MINUTES));
    query.set("with_runtime.lte", String(RUNTIME_LONG_OVER_MINUTES));
  }
  if (filters.runtime === "long") query.set("with_runtime.gte", String(RUNTIME_LONG_OVER_MINUTES + 1));

  return `/discover/movie?${query}`;
}

/** The addresses of the three lists the filters choose from. */
export const GENRES_PATH = "/genre/movie/list";
export const COUNTRIES_PATH = "/configuration/countries";
export const LANGUAGES_PATH = "/configuration/languages";

/** One thing a filter offers: what goes in the address, and what the person reads. */
export type Choice = { value: string; label: string };

const genresSchema = z.object({ genres: z.array(z.object({ id: z.number().int().positive(), name: z.string().min(1) })) });

/** TMDB's genres, in its own order, which is alphabetical. Throws when the answer is not a list of genres. */
export function toGenres(answer: unknown): { id: number; name: string }[] {
  return genresSchema.parse(answer).genres;
}

const byLabel = (a: Choice, b: Choice) => a.label.localeCompare(b.label);

const countrySchema = z.object({ iso_3166_1: z.string().regex(/^[A-Z]{2}$/), english_name: z.string().min(1) });

/** TMDB's countries by their English names, in alphabetical order. Throws when the answer is not a list. */
export function toCountryChoices(answer: unknown): Choice[] {
  return z
    .array(z.unknown())
    .parse(answer)
    .flatMap((entry) => {
      const country = countrySchema.safeParse(entry);
      return country.success ? [{ value: country.data.iso_3166_1, label: country.data.english_name }] : [];
    })
    .sort(byLabel);
}

const languageSchema = z.object({ iso_639_1: z.string().regex(/^[a-z]{2}$/), english_name: z.string().min(1) });

/** TMDB's languages by their English names, in alphabetical order. Throws when the answer is not a list. */
export function toLanguageChoices(answer: unknown): Choice[] {
  return z
    .array(z.unknown())
    .parse(answer)
    .flatMap((entry) => {
      const language = languageSchema.safeParse(entry);
      return language.success ? [{ value: language.data.iso_639_1, label: language.data.english_name }] : [];
    })
    .sort(byLabel);
}
