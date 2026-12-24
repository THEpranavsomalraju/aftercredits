import {
  APP_NAME,
  EXPORT_FILE_TITLE_MAX_CHARS,
  EXPORT_FORMAT_VERSION,
  EXPORT_JSON_NAME,
  EXPORT_ZIP_PREFIX,
  RATING_MAX,
  RATING_MIN,
  type FilmCut,
  type HowWatched,
} from "@/lib/config";
import type { Entry } from "@/lib/calls/model";
import type { DoubleBill } from "@/lib/double-bills/model";
import type { Favourite } from "@/lib/favourites/model";
import type { FilmList } from "@/lib/lists/model";
import { watchDetailsLine } from "@/lib/logs/log";
import { newestFirst, type MyLog } from "@/lib/logs/mine";
import type { Catalogue } from "@/lib/logs/view";
import { localDay, type SavedFilm } from "@/lib/saved/model";
import { toCsv } from "./csv";

// Builds the files in "Download everything". Every function here is a plain function
// of what it is given: nothing reads the clock, the browser or the network.

/** One log with the film's details beside it, so a file can be written without looking anything up. */
export type ExportLog = {
  id: string;
  filmId: string;
  /** "" when we no longer have the film. Such a log is kept in the JSON file and left out of logs.csv. */
  title: string;
  year?: number;
  directors: string[];
  tmdbId?: number;
  /** The address of the film's poster, so a log that comes back can be drawn without asking anyone. */
  poster?: string;
  /** The day they watched it, as year-month-day. "" when the log has no watch date. */
  watchedOn: string;
  rating?: number;
  text: string;
  howWatched?: HowWatched;
  cut?: FilmCut;
  /** The three written details. Who they saw it with is included: the download is the owner's own. */
  versionNote?: string;
  where?: string;
  watchedWith?: string;
  didNotFinish: boolean;
  onlyMe: boolean;
  spoilers: boolean;
  /**
   * True when the log itself is marked as a rewatch, which only a file a person brought can do.
   * A log is also a rewatch when the same film has an earlier one: logs.csv works that out (see logsCsv),
   * and it is not written here, so a log that comes back is exactly the log that went out.
   */
  rewatch: boolean;
  tags: string[];
  /** True when the person keeps what they wrote to themself, however long it is. */
  unpublished: boolean;
  /** When the log was made, as a full date and time. */
  loggedAt?: string;
};

/** Everything a person has put in, and the moment they asked for it. */
export type ExportData = {
  logs: ExportLog[];
  wantToWatch: SavedFilm[];
  lists: FilmList[];
  /** The films at the top of the profile, in the person's order. Left out, there are none. */
  favourites?: Favourite[];
  /** The person's double bills, in their order. Left out, there are none. */
  doubleBills?: DoubleBill[];
  /** "On the record": the person's calls, and the site's guesses, beside what they gave. Left out, there are none. */
  record?: Entry[];
  /** A full date and time: "2026-12-22T19:30:00.000Z". */
  exportedAt: string;
  /** Where the logs were read from. Left out, it is this browser. The readme says which. */
  logsKeptIn?: "account" | "browser";
  /** Where Want to watch was read from. Left out, it is this browser. */
  wantToWatchKeptIn?: "account" | "browser";
  /** Where the lists were read from. Left out, it is this browser. */
  listsKeptIn?: "account" | "browser";
  /** Where the favourites, the double bills and the record were read from. Left out, it is this browser. */
  profilePartsKeptIn?: "account" | "browser";
};

/**
 * A person's logs as the download keeps them, newest first. Every log is kept,
 * private ones too, because the download is the owner's own.
 */
export function toExportLogs(logs: MyLog[], catalogue: Catalogue): ExportLog[] {
  return [...logs].sort(newestFirst).map((log) => {
    const known = catalogue.find(log.film);
    const director = known?.director || log.film.director;
    return {
      id: log.id,
      filmId: known?.id ?? log.film.filmId,
      title: known?.title ?? log.film.title,
      year: known?.year ?? log.film.year,
      directors: known?.directorNames ?? (director ? [director] : []),
      tmdbId: known?.tmdbId ?? log.film.tmdbId,
      poster: known?.poster ?? log.film.poster,
      watchedOn: log.watchedOn ?? "",
      rating: log.rating,
      text: log.text,
      howWatched: log.howWatched,
      cut: log.cut,
      versionNote: log.versionNote,
      where: log.where,
      watchedWith: log.watchedWith,
      didNotFinish: Boolean(log.didNotFinish),
      onlyMe: Boolean(log.onlyMe),
      spoilers: Boolean(log.spoilers) && log.text.trim() !== "",
      rewatch: Boolean(log.rewatch),
      tags: log.tags ?? [],
      unpublished: Boolean(log.unpublished) && log.text.trim() !== "",
      loggedAt: log.loggedAt,
    };
  });
}

/**
 * The columns Letterboxd's CSV importer reads, by its own names.
 * Tags only come from a file a person brought, so most logs have none.
 */
export const LOGS_CSV_HEADER = [
  "tmdbID",
  "Title",
  "Year",
  "Directors",
  "Rating",
  "WatchedDate",
  "Rewatch",
  "Tags",
  "Review",
] as const;

/**
 * The log as CSV, one row per log, newest first as given. A log counts as a
 * rewatch when it is marked as one or the same film has an earlier log. A log's tags
 * are joined with commas, the way Letterboxd writes them. How it was watched, the cut,
 * and the three choices do not fit this layout: the JSON file has them.
 */
export function logsCsv(logs: ExportLog[]): string {
  // The earliest day each film was logged. A log with no date counts as earlier than any day.
  const earliest = new Map<string, string>();
  for (const log of logs) {
    const known = earliest.get(log.filmId);
    if (known === undefined || log.watchedOn < known) earliest.set(log.filmId, log.watchedOn);
  }
  const rows = logs
    .filter((log) => log.title !== "")
    .map((log) => [
      log.tmdbId,
      log.title,
      log.year,
      log.directors.join(", "),
      log.rating,
      log.watchedOn,
      log.rewatch || log.watchedOn > (earliest.get(log.filmId) ?? ""),
      log.tags.join(", "),
      log.text,
    ]);
  return toCsv(LOGS_CSV_HEADER, rows);
}

const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A film title as part of a file name: only a to z, 0 to 9 and dashes survive.
 * "Amélie: Part 2" becomes "amelie-part-2". A title with none of those becomes "film".
 */
export function fileSlug(title: string): string {
  const slug = title
    .normalize("NFKD")
    // Drops the accents that the line above split from their letters.
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, EXPORT_FILE_TITLE_MAX_CHARS)
    .replace(/^-+|-+$/g, "");
  return slug === "" ? "film" : slug;
}

/**
 * One plain-text file for every log with something written, long or short:
 * "reviews/2025-12-19-orbit.txt". A few lines about the log come first, then
 * a blank line, then the words exactly as written.
 */
export function reviewFiles(logs: ExportLog[]): Record<string, string> {
  const files: Record<string, string> = {};

  for (const log of logs) {
    if (log.text.trim() === "") continue;

    const day = DAY_SHAPE.test(log.watchedOn) ? log.watchedOn : "undated";
    const name = `reviews/${day}-${fileSlug(log.title)}`;
    // Two logs of one film on one day get "-2", "-3" and so on.
    let path = `${name}.txt`;
    for (let copy = 2; path in files; copy++) path = `${name}-${copy}.txt`;

    const about = [
      log.year === undefined ? log.title : `${log.title} (${log.year})`,
      log.directors.length > 0 ? `Directed by ${log.directors.join(", ")}` : "",
      log.watchedOn === "" ? "" : `Watched ${log.watchedOn}`,
      log.rating === undefined ? "" : `Rating: ${log.rating} out of ${RATING_MAX}`,
      watchDetailsLine(log),
      log.didNotFinish ? "Did not finish" : "",
      log.onlyMe ? "Only you can see this" : "",
      log.spoilers ? "Contains spoilers" : "",
      log.tags.length > 0 ? `Tags: ${log.tags.join(", ")}` : "",
    ];
    files[path] = `${about.filter(Boolean).join("\n")}\n\n${log.text}\n`;
  }
  return files;
}

export const WANT_TO_WATCH_CSV_HEADER = ["tmdbID", "Title", "Year", "ReleaseDate", "RuntimeMinutes", "SavedAt"] as const;

/** "Want to watch" as CSV, one row per film, in the order given. */
export function wantToWatchCsv(films: SavedFilm[]): string {
  return toCsv(
    WANT_TO_WATCH_CSV_HEADER,
    films.map((film) => [film.tmdbId, film.title, film.year, film.releaseDate, film.runtime, film.savedAt]),
  );
}

export const LISTS_CSV_HEADER = [
  "List",
  "ListDescription",
  "Ranked",
  "Position",
  "tmdbID",
  "Title",
  "Year",
  "Note",
  "AddedAt",
] as const;

/**
 * The person's own lists as CSV: one row per film per list, in the list's order.
 * Position counts from 1. A list with no films has no rows here. The JSON file still has it.
 */
export function listsCsv(lists: FilmList[]): string {
  const rows = lists.flatMap((list) =>
    list.entries.map((entry, index) => [
      list.name,
      list.description,
      list.ranked,
      index + 1,
      entry.film.tmdbId,
      entry.film.title,
      entry.film.year,
      entry.note,
      entry.addedAt,
    ]),
  );
  return toCsv(LISTS_CSV_HEADER, rows);
}

/** Everything in one JSON file, including what the CSV files cannot hold. */
export function exportJson(data: ExportData): string {
  const everything = {
    app: APP_NAME,
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: data.exportedAt,
    logs: data.logs,
    wantToWatch: data.wantToWatch,
    lists: data.lists,
    favourites: data.favourites ?? [],
    doubleBills: data.doubleBills ?? [],
    record: data.record ?? [],
  };
  return `${JSON.stringify(everything, null, 2)}\n`;
}

/** The short note that says what each file is. */
export function readmeText(
  exportedAt: string,
  logsKeptIn: "account" | "browser" = "browser",
  wantToWatchKeptIn: "account" | "browser" = "browser",
  listsKeptIn: "account" | "browser" = "browser",
  profilePartsKeptIn: "account" | "browser" = "browser",
): string {
  // Where things are kept, as true of the code: see createMyLogs in lib/logs/store.ts, createMySaved in
  // lib/saved/store.ts and createMyLists in lib/lists/store.ts. Want to watch and the lists are only ever in an
  // account that keeps the log too.
  const wantInAccount = logsKeptIn === "account" && wantToWatchKeptIn === "account";
  const listsInAccount = logsKeptIn === "account" && listsKeptIn === "account";
  const fromThisBrowser = "the browser you downloaded this in, the only place";
  let whereKept = `- Your log, Want to watch and your lists come from the browser you downloaded
  this in, the only place they're kept.`;
  if (wantInAccount && listsInAccount) whereKept = "- Your log, Want to watch and your lists come from your account.";
  else if (wantInAccount) whereKept = `- Your log and Want to watch come from your account. Your lists come from
  ${fromThisBrowser} they're kept.`;
  else if (listsInAccount) whereKept = `- Your log and your lists come from your account. Want to watch comes from
  ${fromThisBrowser} it's kept.`;
  else if (logsKeptIn === "account") whereKept = `- Your log comes from your account. Want to watch and your lists come from
  ${fromThisBrowser} they're kept.`;
  // Favourites, double bills and calls: createMyFavourites, createMyDoubleBills and createMyRecord, which all
  // follow whether the copy has a database (lib/kept-for-person.ts).
  const partsKept =
    profilePartsKeptIn === "account"
      ? "- Your favourites, double bills and calls come from your account."
      : `- Your favourites, double bills and calls come from the browser you
  downloaded this in, the only place they're kept.`;

  return `${APP_NAME}: your data
Downloaded ${exportedAt}

Everything you've put into ${APP_NAME}.

logs.csv
  Every film you logged, one row each, newest first. The columns are the ones
  Letterboxd's CSV importer reads: tmdbID, Title, Year, Directors, Rating
  (${RATING_MIN} to ${RATING_MAX}), WatchedDate (year-month-day), Rewatch, Tags and Review.
  A film counts as a rewatch when you logged it before. A log with no watch
  date has an empty WatchedDate.

reviews/
  One plain text file for each log you wrote something on, long or short.
  The first lines give the film, the date and your rating. Your words follow.

want-to-watch.csv
  Your Want to watch films.

lists.csv
  Your lists, one row per film per list, with its position and your note.

${EXPORT_JSON_NAME}
  Everything above in one file, plus what the CSV files can't hold: how you
  watched a film, which cut, did not finish, only you can see this, marked
  as a spoiler, and whether a review is private. Your favourites, your
  double bills and your calls are in this file and no other.

Things to know

- Logs marked "Only you can see this" and your private reviews are in these
  files. Take them out of logs.csv before you give it to another site, or
  they may be shown there.
${whereKept}
${partsKept}
- In the CSV files, text that starts with =, +, - or @ has a single quote put
  in front. That stops a spreadsheet running it as a formula.
  ${EXPORT_JSON_NAME} and the review files have your words exactly as written.
`;
}

/** The zip's own name, with the day on the person's calendar: "halation-data-2026-12-22.zip". */
export function exportZipName(now: Date): string {
  return `${EXPORT_ZIP_PREFIX}-${localDay(now)}.zip`;
}

/**
 * Every file in the download, as its path inside the zip and its text.
 * No path uses anything a person typed: a review file is named by its day and
 * the film's title cut down to plain letters, digits and dashes.
 */
export function buildExportFiles(data: ExportData): Record<string, string> {
  return {
    "README.txt": readmeText(data.exportedAt, data.logsKeptIn, data.wantToWatchKeptIn, data.listsKeptIn, data.profilePartsKeptIn),
    "logs.csv": logsCsv(data.logs),
    "want-to-watch.csv": wantToWatchCsv(data.wantToWatch),
    "lists.csv": listsCsv(data.lists),
    [EXPORT_JSON_NAME]: exportJson(data),
    ...reviewFiles(data.logs),
  };
}
