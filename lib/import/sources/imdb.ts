import { IMDB_FILM_TITLE_TYPES, IMDB_RATING_SCALE } from "@/lib/config";
import { ImportError } from "@/lib/letterboxd/parse";
import { columnKey, readYear, type Table } from "./table";
import { toHalfStars } from "./rating";
import type { ChosenFile, SourceFilm } from "./types";

// Reading the ratings file a person downloads from IMDb. The file comes from them: we never ask IMDb for anything.
//
// The columns, as people who have the file describe them (IMDb does not document it):
//   Const, Your Rating, Date Rated, Title, Original Title, URL, Title Type, IMDb Rating,
//   Runtime (mins), Year, Genres, Num Votes, Release Date, Directors
// Files from before about 2023 have no Original Title. Columns are found by name, so the order does not matter.

/** IMDb's id for a title: "tt" and at least seven digits. */
export const IMDB_ID = /^tt\d{7,10}$/;

/** True when a table is an IMDb file of any kind: it has their id column and their type column. */
export function isImdbTable(table: Table): boolean {
  return ["const", "titletype", "title"].every((column) => table.columns.includes(column));
}

/** True when a "Title Type" cell names a film. See IMDB_FILM_TITLE_TYPES for which ones do. */
export function isFilmTitleType(titleType: string): boolean {
  return IMDB_FILM_TITLE_TYPES.includes(columnKey(titleType));
}

/**
 * The films in an IMDb ratings file. Only films are read: series, episodes and the rest are counted and left out.
 *
 * "Date Rated" is the day the rating was given, which is not always the day the film was watched,
 * so no watch dates are read from this file.
 */
export function readImdbRatings(table: Table): ChosenFile {
  // A list or watchlist from IMDb has the same columns with a Position in front. Its films are not all watched.
  if (table.columns.includes("position") || !table.columns.includes("yourrating")) {
    throw new ImportError(
      "That is a list from IMDb, not your ratings. A list can hold films you have not watched, so it is not brought over. Choose your ratings file.",
    );
  }

  const films = new Map<string, SourceFilm>();
  let notFilms = 0;
  let noId = 0;

  for (const row of table.rows) {
    const title = row.title || row.originaltitle;
    if (!title) continue;
    if (!isFilmTitleType(row.titletype ?? "")) {
      notFilms++;
      continue;
    }
    const imdbId = IMDB_ID.test(row.const ?? "") ? row.const : undefined;
    if (!imdbId) noId++;

    const year = readYear(row.year);
    // The same title twice in one file is one film.
    const key = imdbId ?? `${title.toLowerCase()}|${year ?? ""}`;
    if (films.has(key)) continue;
    films.set(key, {
      title,
      year,
      rating: toHalfStars(Number(row.yourrating || Number.NaN), IMDB_RATING_SCALE),
      review: null,
      ...(imdbId && { imdbId }),
    });
  }

  if (films.size === 0) {
    throw new ImportError(
      notFilms > 0
        ? "That IMDb file has no films in it, only series and episodes, so there is nothing to bring over."
        : "That IMDb file has no films in it, so there is nothing to bring over.",
    );
  }

  const about = ["This is a ratings file from IMDb. Its ratings are out of 10, so each one is halved: 7 becomes 3.5 stars."];
  if (notFilms > 0) {
    about.push(
      notFilms === 1
        ? "1 row is a series, an episode or something else that is not a film, so it is left out."
        : `${notFilms.toLocaleString("en-US")} rows are series, episodes or other things that are not films, so they are left out.`,
    );
  }

  const warnings: string[] = [];
  if (table.cut) warnings.push("That file has more rows than we read, so the extra rows were skipped.");
  if (noId > 0) {
    warnings.push(
      noId === 1 ? "1 film has no IMDb id, so it is looked up by its title." : `${noId.toLocaleString("en-US")} films have no IMDb id, so they are looked up by title.`,
    );
  }

  return { kind: "imdb", whole: { films: [...films.values()], diary: [], warnings, wanted: [], lists: [] }, about };
}
