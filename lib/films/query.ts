import { z } from "zod";
import {
  FILM_PLACE_MAX_CHARS,
  FILMS_MAX_PAGES,
  FILMS_PAGE_SIZE,
  RUNTIME_LONG_OVER_MINUTES,
  RUNTIME_SHORT_UNDER_MINUTES,
  SEARCH_MAX_CHARS,
} from "@/lib/config";
import { usualRatingOf } from "@/lib/calls/guess";
import { filmMatcher } from "./match";
import { formatRuntime } from "@/lib/format";
import type { Film } from "./types";

/**
 * The orders the Films page can be in. "popular" is the one it opens with. With no search and no filter
 * that is the films that matter now (see findFilms in lib/films/search.ts).
 */
export const SORTS = [
  { value: "popular", label: "Popular" },
  { value: "everyone", label: "Highest rated" },
  { value: "newest", label: "Newest" },
  { value: "title", label: "Title, A to Z" },
] as const;

/** The three runtime ranges a person can filter by: short, feature length, and long. */
const shortUnder = formatRuntime(RUNTIME_SHORT_UNDER_MINUTES);
const longOver = formatRuntime(RUNTIME_LONG_OVER_MINUTES);

export const RUNTIME_RANGES = [
  { value: "short", label: `Under ${shortUnder}` },
  { value: "feature", label: `${shortUnder} to ${longOver}` },
  { value: "long", label: `Over ${longOver}` },
] as const;

export type RuntimeRange = (typeof RUNTIME_RANGES)[number]["value"];

/**
 * What the Films page reads from its address: /films?q=tide&sort=newest&genre=Drama&page=2
 * Anything missing or wrong falls back to the default, so a bad link still shows the page.
 */
export const filmQuerySchema = z.object({
  q: z.string().trim().max(SEARCH_MAX_CHARS).catch(""),
  sort: z.enum(["popular", "everyone", "newest", "title"]).catch("popular"),
  genre: z.string().trim().max(40).catch(""),
  country: z.string().trim().max(FILM_PLACE_MAX_CHARS).catch(""),
  language: z.string().trim().max(FILM_PLACE_MAX_CHARS).catch(""),
  /** One of the RUNTIME_RANGES, or "" for any runtime. */
  runtime: z.enum(["", "short", "feature", "long"]).catch(""),
  page: z.coerce.number().int().min(1).max(FILMS_MAX_PAGES).catch(1),
});

export type FilmQuery = z.infer<typeof filmQuerySchema>;

export type FilmResults = {
  /** The films to show, already searched, filtered, sorted, and cut to the page. */
  films: Film[];
  /** How many films match in total, including ones not shown yet. */
  total: number;
};

/**
 * Search, filter, sort, and page a list of films we hold in full. Only the made-up demo films are read this
 * way, on a laptop with no TMDB token. Every other search goes to TMDB (lib/films/search.ts).
 *
 * Search forgives typos, missing accents and punctuation (see lib/films/match.ts), and the
 * best matches come first: with a search, films are ordered by how well they match, and the
 * chosen sort only orders films that match equally well. The query always carries a sort
 * (the default is "popular"), so there is no telling a chosen sort from the default one,
 * and a search for "alien" should open with "Alien" under any of them.
 *
 * "pageSize" is how many films one page holds: the Films page and the film pickers differ.
 */
export function queryFilms(all: Film[], query: FilmQuery, pageSize: number = FILMS_PAGE_SIZE): FilmResults {
  // Without a search every film is in the same tier, so only the sort decides the order.
  const tierOf = query.q === "" ? () => 0 : filmMatcher(query.q);

  const matching: { film: Film; tier: number }[] = [];
  for (const film of all) {
    if (query.genre && film.genre !== query.genre) continue;
    // A film without details has no country or language, so it only shows when those filters are off.
    if (query.country && !film.details?.countries.includes(query.country)) continue;
    if (query.language && film.details?.language !== query.language) continue;
    if (query.runtime && runtimeRangeOf(film.runtime) !== query.runtime) continue;
    const tier = tierOf(film);
    if (tier !== null) matching.push({ film, tier });
  }

  const bySort = (a: Film, b: Film) => {
    if (query.sort === "newest") return b.year - a.year;
    if (query.sort === "title") return a.title.localeCompare(b.title);
    // The score each film shows as its Everyone score, which is TMDB's average until enough people rate it here.
    if (query.sort === "everyone") return shownScoreOf(b) - shownScoreOf(a);
    // "Popular" is the films with the most ratings here, and among films level on that, the most votes on TMDB.
    return b.ratingCount - a.ratingCount || (b.tmdbRating?.votes ?? 0) - (a.tmdbRating?.votes ?? 0);
  };
  const sorted = matching.sort((a, b) => a.tier - b.tier || bySort(a.film, b.film)).map((match) => match.film);

  // "Show more" raises the page number, and each page adds to what is already shown.
  return { films: sorted.slice(0, query.page * pageSize), total: sorted.length };
}

/**
 * The number a film shows under Everyone, for putting films in order: its Everyone score, or TMDB's average
 * where it has too few ratings here. 0 for a film with neither, which keeps such films in the order they came in.
 */
export function shownScoreOf(film: Pick<Film, "everyoneScore" | "ratingCount" | "tmdbRating">): number {
  return usualRatingOf(film)?.value ?? 0;
}

/** Every genre in a list of films, in alphabetical order, each once. */
export function genresOf(films: Film[]): string[] {
  return [...new Set(films.map((film) => film.genre))].sort();
}

/** True when the query narrows the films in any way. Sort and page only change what order and how many. */
export function isFiltered(query: FilmQuery): boolean {
  return [query.q, query.genre, query.country, query.language, query.runtime].some((value) => value !== "");
}

/**
 * True when the Films page shows its layers above every film: nothing is searched for, no filter is chosen, and
 * the order is the one the page opens with. Anything typed or chosen swaps them for the films that fit. The page
 * number does not count, so "Show more" under the layers keeps them.
 */
export function showsLayers(query: FilmQuery): boolean {
  return !isFiltered(query) && query.sort === "popular";
}

/**
 * Which range a runtime in minutes falls in. The limits themselves are feature length:
 * with limits of 90 and 150, 89 is short, 90 and 150 are feature, and 151 is long.
 * A film with no known runtime (0) is in no range.
 */
export function runtimeRangeOf(minutes: number): RuntimeRange | "" {
  if (!(minutes > 0)) return "";
  if (minutes < RUNTIME_SHORT_UNDER_MINUTES) return "short";
  if (minutes > RUNTIME_LONG_OVER_MINUTES) return "long";
  return "feature";
}

/** Every country that produced one of these films, in alphabetical order, each once. */
export function countriesOf(films: Film[]): string[] {
  return [...new Set(films.flatMap((film) => film.details?.countries ?? []))].sort();
}

/** Every language these films were made in, in alphabetical order, each once. Unknown ("") is left out. */
export function languagesOf(films: Film[]): string[] {
  const languages = films.map((film) => film.details?.language ?? "").filter((language) => language !== "");
  return [...new Set(languages)].sort();
}

/** The runtime ranges that have at least one of these films, shortest first. */
export function runtimeRangesOf(films: Film[]): RuntimeRange[] {
  const found = new Set(films.map((film) => runtimeRangeOf(film.runtime)));
  return RUNTIME_RANGES.map((range) => range.value).filter((value) => found.has(value));
}

/**
 * The Films page address for a query: { q: "tide", sort: "newest" } becomes /films?q=tide&sort=newest
 * Defaults are left out, so the plain page is just /films.
 */
export function filmsAddress(query: Partial<FilmQuery>): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.sort && query.sort !== "popular") params.set("sort", query.sort);
  if (query.genre) params.set("genre", query.genre);
  if (query.country) params.set("country", query.country);
  if (query.language) params.set("language", query.language);
  if (query.runtime) params.set("runtime", query.runtime);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const text = params.toString();
  return text ? `/films?${text}` : "/films";
}
