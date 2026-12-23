import { ImportError, type ImportedDiaryEntry } from "@/lib/letterboxd/parse";
import { guessRatingScale, toHalfStars } from "./rating";
import { findColumn, readDay, readTable, readYear, type Table } from "./table";
import type { ChosenFile, SourceFilm } from "./types";

// Reading a plain CSV file: any spreadsheet with a column of film titles. There is no screen for
// saying which column is which. A few common names are known, and the rest of the file is ignored.

/** The names each column may go by, as columnKey writes them. The first one a file has is used. */
export const PLAIN_COLUMNS = {
  title: ["title", "name", "film", "movie"],
  year: ["year", "releaseyear"],
  rating: ["rating", "yourrating", "myrating", "score"],
  date: ["watcheddate", "datewatched", "date"],
  review: ["review"],
} as const;

/** True when a table can be read as a plain list of films: it has a title column. */
export function isPlainTable(table: Table): boolean {
  return findColumn(table, PLAIN_COLUMNS.title) !== null;
}

/**
 * The films in a plain CSV file. A title is needed in every row. A year, a rating, a day watched
 * and a review are read when their columns are there.
 *
 * The scale of the ratings is guessed from the largest one (see guessRatingScale), and the guess
 * is said in `about`. A film on several rows is one film: a later row's rating and review replace an earlier one's.
 */
export function readPlainCsv(table: Table): ChosenFile {
  const columns = {
    title: findColumn(table, PLAIN_COLUMNS.title),
    year: findColumn(table, PLAIN_COLUMNS.year),
    rating: findColumn(table, PLAIN_COLUMNS.rating),
    date: findColumn(table, PLAIN_COLUMNS.date),
    review: findColumn(table, PLAIN_COLUMNS.review),
  };
  const cell = (row: Record<string, string>, column: string | null) => (column === null ? "" : (row[column] ?? ""));

  const rows = table.rows.filter((row) => cell(row, columns.title) !== "");
  if (rows.length === 0) throw new ImportError("That file has no films in it, so there is nothing to bring over.");

  const written = rows.map((row) => cell(row, columns.rating)).filter((text) => text !== "");
  const scale = guessRatingScale(written.map(Number));

  const films = new Map<string, SourceFilm>();
  const diary = new Map<string, ImportedDiaryEntry>();
  let badRatings = 0;
  let badDates = 0;

  for (const row of rows) {
    const title = cell(row, columns.title);
    const year = readYear(cell(row, columns.year));
    const key = `${title.toLowerCase()}|${year ?? ""}`;
    const film: SourceFilm = films.get(key) ?? { title, year, rating: null, review: null, undatedReview: null };
    films.set(key, film);

    const ratingText = cell(row, columns.rating);
    const rating = ratingText === "" || scale === null ? null : toHalfStars(Number(ratingText), scale);
    // A plain 0 is how many spreadsheets say "not rated", so it is not counted as a mistake.
    if (ratingText !== "" && rating === null && Number(ratingText) !== 0) badRatings++;
    if (rating !== null) film.rating = rating;

    const review = cell(row, columns.review);
    if (review !== "") film.review = review;

    const dateText = cell(row, columns.date);
    const watchedOn = readDay(dateText);
    if (dateText !== "" && watchedOn === null) badDates++;
    if (watchedOn !== null) {
      // A row with a day is one viewing, and what the row says belongs to that viewing.
      diary.set(`${key}|${watchedOn}`, { title, year, watchedOn, rewatch: false, rating, ...(review !== "" && { review }) });
    } else if (review !== "") {
      film.undatedReview = review;
    }
  }

  // Oldest first, whatever order the rows came in. A viewing is a rewatch when the same film has an earlier one.
  const viewings = [...diary.values()].sort((a, b) => a.watchedOn.localeCompare(b.watchedOn));
  const seen = new Set<string>();
  for (const entry of viewings) {
    const key = `${entry.title.toLowerCase()}|${entry.year ?? ""}`;
    entry.rewatch = seen.has(key);
    seen.add(key);
  }

  const about = ["This is a CSV file with a column of film titles."];
  if (scale === 5) about.push("Its ratings look like they are out of 5, so they are kept as they are.");
  if (scale === 10) about.push("Its ratings look like they are out of 10, so each one is halved: 7 becomes 3.5 stars.");
  if (scale === 100) about.push("Its ratings look like they are out of 100, so 70 becomes 3.5 stars.");

  const warnings: string[] = [];
  if (table.cut) warnings.push("That file has more rows than we read, so the extra rows were skipped.");
  if (badRatings > 0) {
    warnings.push(
      scale === null && written.length > 0
        ? "We could not tell what scale the ratings are on, so they were skipped. Ratings out of 5, 10 or 100 can be read."
        : badRatings === 1
          ? "1 rating could not be read, so it was skipped."
          : `${badRatings.toLocaleString("en-US")} ratings could not be read, so they were skipped.`,
    );
  }
  if (badDates > 0) {
    warnings.push(
      `${badDates === 1 ? "1 date was" : `${badDates.toLocaleString("en-US")} dates were`} not written year-month-day, like 2026-03-01, so ${badDates === 1 ? "it was" : "they were"} skipped.`,
    );
  }

  return {
    kind: "csv",
    whole: {
      films: [...films.values()],
      diary: viewings,
      warnings,
      wanted: [],
      lists: [],
    },
    about,
  };
}

/** Reads CSV text straight into films. For tests and callers that have text, not a table. */
export function readPlainCsvText(text: string): ChosenFile {
  return readPlainCsv(readTable(text));
}
