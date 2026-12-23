import { IMPORTED_FILMS_PAGE_SIZE } from "@/lib/config";
import type { KeptFilm } from "./model";
import { countByDecade, decadeOf } from "./stats";

// Which kept films the profile shows, and in what order.
// Plain functions of the kept films, so they work the same when the films come from the database (#4).

/** The ways the films can be ordered. The id is kept in the page, and the label is what people read. */
export const KEPT_ORDERS = [
  { id: "watched", label: "Watch date" },
  { id: "rating", label: "Rating" },
] as const;

export type KeptOrder = (typeof KEPT_ORDERS)[number]["id"];

/**
 * A copy of the films in one order: newest watch date first, or highest rating first.
 * A film without a watch date or a rating goes last. Films that tie on rating go newest
 * watched first, and films that still tie go by title, so the order never shifts between draws.
 */
export function orderKept(films: KeptFilm[], order: KeptOrder): KeptFilm[] {
  // Watch dates are "YYYY-MM-DD", so comparing them as text compares them as days.
  const newestWatched = (a: KeptFilm, b: KeptFilm) => (b.watchedOn ?? "").localeCompare(a.watchedOn ?? "");
  const byTitle = (a: KeptFilm, b: KeptFilm) => a.title.localeCompare(b.title);

  return [...films].sort((a, b) => {
    if (order === "rating") return (b.rating ?? 0) - (a.rating ?? 0) || newestWatched(a, b) || byTitle(a, b);
    return newestWatched(a, b) || byTitle(a, b);
  });
}

/** The release decades that have at least one of the films, newest first: [2020, 2010, 1990]. */
export function keptDecades(films: KeptFilm[]): number[] {
  return countByDecade(films.map((film) => film.year ?? null))
    .filter(({ count }) => count > 0)
    .map(({ decade }) => decade)
    .reverse();
}

export type KeptView = {
  order: KeptOrder;
  /** A decade's first year, to show only its films, or null for every film. */
  decade: number | null;
  /** How many pages to show. Each "Show more" adds one. */
  pages: number;
};

/**
 * The films to draw, and how many there are in all once narrowed.
 * A film with no year is in no decade, so it only shows when no decade is chosen.
 */
export function shownKept(films: KeptFilm[], view: KeptView): { films: KeptFilm[]; total: number } {
  const narrowed =
    view.decade === null ? films : films.filter((film) => film.year !== undefined && decadeOf(film.year) === view.decade);
  return {
    films: orderKept(narrowed, view.order).slice(0, view.pages * IMPORTED_FILMS_PAGE_SIZE),
    total: narrowed.length,
  };
}
