import { SEEN_RELATED_MIN_FILMS, SEEN_RELATED_ROW_SIZE, SEEN_ROW_MIN_FILMS, SEEN_ROW_SIZE } from "@/lib/config";
import type { ListedFilm } from "@/lib/films/types";
import { filmKeyOf } from "@/lib/logs/mine";

// The rows of "Seen any of these?" (#336), the home page of a new account. Where the films come from is in
// lib/home/seen-source.ts. Everything here is a plain function, used on the server and in the browser.
//
// The Films page is the day's programme: what to watch. This page is about what a person has seen, so its rows
// do not change with the day: the films most people have seen, the last few years, the decades, and two lists
// kept by hand.

/** One row as the page draws it. */
export type SeenRow = {
  /** Different for each row on the page. A row that goes with a rated film is "by-" and the director, or "year-" and the year. */
  id: string;
  heading: string;
  /** A few quiet words beside the heading. */
  note?: string;
  films: ListedFilm[];
};

/** A row before it is laid out: every film it could show, the likeliest to have been seen first. */
export type RowToFill = SeenRow & {
  /**
   * True for a row that goes with a film the person rated. It may show a film another row shows, because a
   * director's films with some missing is not what its heading says, and it takes no film away from the rows under it.
   */
  related?: boolean;
};

/** One name for a film, the same one a log of it has (filmKeyOf in lib/logs/mine.ts). */
export function seenKey(film: Pick<ListedFilm, "id" | "tmdbId">): string {
  return filmKeyOf({ filmId: film.id, tmdbId: film.tmdbId });
}

/**
 * The rows as the page shows them, in the order given.
 *
 * - A film the person has logged is in no row: the page only asks about films it has not asked about.
 * - A film is on the page once, in the first row that has it. A related row is the exception (see RowToFill).
 * - A row holds at most SEEN_ROW_SIZE films, and a related one SEEN_RELATED_ROW_SIZE.
 * - A row left with fewer than SEEN_ROW_MIN_FILMS, or SEEN_RELATED_MIN_FILMS for a related one, is left out.
 *   Nothing is added to fill it.
 *
 * `logged` holds the keys of the films the person has logged (seenKey).
 */
export function layOutRows(rows: RowToFill[], logged: ReadonlySet<string>): SeenRow[] {
  const onPage = new Set<string>();
  const laidOut: SeenRow[] = [];
  const ids = new Set<string>();

  for (const { related = false, ...row } of rows) {
    // Two rows for one director, or one year, are one row.
    if (ids.has(row.id)) continue;
    const inRow = new Set<string>();
    const films = row.films
      .filter((film) => {
        const key = seenKey(film);
        if (logged.has(key) || inRow.has(key) || (!related && onPage.has(key))) return false;
        inRow.add(key);
        return true;
      })
      .slice(0, related ? SEEN_RELATED_ROW_SIZE : SEEN_ROW_SIZE);
    if (films.length < (related ? SEEN_RELATED_MIN_FILMS : SEEN_ROW_MIN_FILMS)) continue;
    if (!related) for (const film of films) onPage.add(seenKey(film));
    ids.add(row.id);
    laidOut.push({ ...row, films });
  }
  return laidOut;
}

/** "The 1990s", for the decade that starts in 1990. */
export function decadeHeading(firstYear: number): string {
  return `The ${firstYear}s`;
}

/** What is known about a rated film, for the row that goes with it. */
export type RatedFilm = {
  film: Pick<ListedFilm, "id" | "tmdbId" | "year">;
  /** The film's one director, or null when it has none or more than one: a row is by one person. */
  director: { id: number; name: string } | null;
  /** The films that director made, the best known first. */
  directed: ListedFilm[];
  /** The most seen films of the year it came out. */
  sameYear: ListedFilm[];
};

/**
 * The row that goes with a film a person rated: more by its director, when there are at least
 * SEEN_RELATED_MIN_FILMS others, and otherwise more from its year. Null when neither has enough films.
 * The rated film is in neither. layOutRows takes out what the person has logged.
 */
export function relatedRow({ film, director, directed, sameYear }: RatedFilm): RowToFill | null {
  const rated = seenKey(film);
  const others = (films: ListedFilm[]) => films.filter((one) => seenKey(one) !== rated);

  const byDirector = others(directed);
  if (director && byDirector.length >= SEEN_RELATED_MIN_FILMS) {
    return { id: `by-${director.id}`, heading: `More by ${director.name}`, films: byDirector, related: true };
  }
  const ofYear = others(sameYear);
  if (ofYear.length >= SEEN_RELATED_MIN_FILMS) {
    return { id: `year-${film.year}`, heading: `Also from ${film.year}`, films: ofYear, related: true };
  }
  return null;
}

/**
 * The rows with one more, which goes with a film rated in the row `after`. It sits right under that row, so
 * nothing the person is looking at moves. With no such row on the page it goes first. The same rows come back
 * when the page already has this row.
 */
export function withRowAfter(rows: SeenRow[], row: SeenRow, after: string | null): SeenRow[] {
  if (rows.some((one) => one.id === row.id)) return rows;
  const at = after === null ? -1 : rows.findIndex((one) => one.id === after);
  return [...rows.slice(0, at + 1), row, ...rows.slice(at + 1)];
}
