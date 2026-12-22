import { z } from "zod";
import { FILMS_PAGE_SIZE, SEARCH_MAX_CHARS } from "@/lib/config";
import type { Film } from "./types";

export const SORTS = [
  { value: "everyone", label: "Highest rated" },
  { value: "newest", label: "Newest" },
  { value: "title", label: "Title, A to Z" },
] as const;

/**
 * What the Films page reads from its address: /films?q=tide&sort=newest&genre=Drama&page=2
 * Anything missing or wrong falls back to the default, so a bad link still shows the page.
 */
export const filmQuerySchema = z.object({
  q: z.string().trim().max(SEARCH_MAX_CHARS).catch(""),
  sort: z.enum(["everyone", "newest", "title"]).catch("everyone"),
  genre: z.string().trim().max(40).catch(""),
  page: z.coerce.number().int().min(1).max(1000).catch(1),
});

export type FilmQuery = z.infer<typeof filmQuerySchema>;

export type FilmResults = {
  /** The films to show, already searched, filtered, sorted, and cut to the page. */
  films: Film[];
  /** How many films match in total, including ones not shown yet. */
  total: number;
};

/** Search, filter, sort, and page a list of films. */
export function queryFilms(all: Film[], query: FilmQuery): FilmResults {
  const search = query.q.toLowerCase();

  const matching = all.filter((film) => {
    if (query.genre && film.genre !== query.genre) return false;
    return `${film.title} ${film.director}`.toLowerCase().includes(search);
  });

  const sorted = [...matching].sort((a, b) => {
    if (query.sort === "newest") return b.year - a.year;
    if (query.sort === "title") return a.title.localeCompare(b.title);
    return b.everyoneScore - a.everyoneScore;
  });

  // "Show more" raises the page number, and each page adds to what is already shown.
  return { films: sorted.slice(0, query.page * FILMS_PAGE_SIZE), total: sorted.length };
}

/** Every genre in a list of films, in alphabetical order, each once. */
export function genresOf(films: Film[]): string[] {
  return [...new Set(films.map((film) => film.genre))].sort();
}

/**
 * The Films page address for a query: { q: "tide", sort: "newest" } becomes /films?q=tide&sort=newest
 * Defaults are left out, so the plain page is just /films.
 */
export function filmsAddress(query: Partial<FilmQuery>): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.sort && query.sort !== "everyone") params.set("sort", query.sort);
  if (query.genre) params.set("genre", query.genre);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const text = params.toString();
  return text ? `/films?${text}` : "/films";
}
