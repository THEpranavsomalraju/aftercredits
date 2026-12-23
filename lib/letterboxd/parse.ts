import { unzipSync } from "fflate";
import {
  IMPORT_MAX_ROWS_PER_FILE,
  IMPORT_MAX_UNZIPPED_BYTES,
  IMPORT_MAX_ZIP_BYTES,
  RATING_MAX,
  RATING_MIN,
} from "../config";
import { isValidRating } from "../reviews";
import { parseCsvRecords } from "./csv";

const BYTES_PER_MB = 1024 * 1024;

/** One film from the export, with everything the person recorded about it. */
export type ImportedFilm = {
  title: string;
  /** Null when the export has no year for the film. */
  year: number | null;
  /** 0.5 to 5, or null when the person watched it without rating it. */
  rating: number | null;
  /** The person's most recent review text, or null. */
  review: string | null;
  /**
   * The most recent review that has no watch date, or null. Such a review belongs to no viewing,
   * so it is the only writing that is not on a diary entry. A reader that leaves this out is
   * saying it does not tell the two apart (see entriesOf in lib/import/model.ts).
   */
  undatedReview?: string | null;
};

/** One viewing on one day. A film can have several. */
export type ImportedDiaryEntry = {
  title: string;
  year: number | null;
  /** YYYY-MM-DD */
  watchedOn: string;
  rewatch: boolean;
  /** The rating given with this viewing. It belongs to this viewing, not to the film. */
  rating: number | null;
  /** What the person wrote about this viewing. Left out or null when they wrote nothing. */
  review?: string | null;
  /** The tags the person put on this viewing. Left out when there are none. */
  tags?: string[];
};

export type ParsedExport = {
  films: ImportedFilm[];
  diary: ImportedDiaryEntry[];
  /** Things we skipped, in words we can show the person. */
  warnings: string[];
};

/** Thrown when the file cannot be imported at all. The message is safe to show. */
export class ImportError extends Error {}

// The only files we read. They sit at the top level of the zip. Folders such
// as deleted/ hold entries the person removed, so we must not read those.
export const FILES = ["watched.csv", "ratings.csv", "diary.csv", "reviews.csv"] as const;
export type FileName = (typeof FILES)[number];

/**
 * Reads a Letterboxd export zip and returns plain data.
 *
 * It never writes to disk and never uses a path from inside the zip, so a
 * hostile file cannot place anything on the server. It does not touch the
 * database. Matching films to TMDB is a separate step.
 *
 * TODO: the column names below are from memory. Check them against a real
 * export before the import ships (see issue #12).
 */
export function parseLetterboxdExport(zip: Uint8Array): ParsedExport {
  if (zip.byteLength > IMPORT_MAX_ZIP_BYTES) {
    throw new ImportError(`That file is over ${IMPORT_MAX_ZIP_BYTES / BYTES_PER_MB} MB. A Letterboxd export is much smaller.`);
  }

  const texts = readCsvFiles(zip);
  if (texts.size === 0) {
    throw new ImportError(
      "That zip isn’t a Letterboxd export. It should contain ratings.csv or diary.csv.",
    );
  }
  return parseExportFiles(texts);
}

/**
 * Reads the text of an export's files, however they arrived: out of the zip, or
 * as loose files when the browser had already unzipped the download.
 */
export function parseExportFiles(texts: ReadonlyMap<FileName, string>): ParsedExport {
  const warnings: string[] = [];
  const films = new Map<string, ImportedFilm>();
  const diary = new Map<string, ImportedDiaryEntry>();
  let badRatings = 0;

  const rating = (raw: string | undefined): number | null => {
    if (!raw) return null;
    const value = Number(raw);
    if (isValidRating(value)) return value;
    badRatings++;
    return null;
  };

  // Finds the film in our list, or adds it.
  const filmFor = (row: Record<string, string>): ImportedFilm | null => {
    const title = row["name"];
    if (!title) return null;
    const year = parseYear(row["year"]);
    const key = `${title.toLowerCase()}|${year ?? ""}`;
    let film = films.get(key);
    if (!film) {
      film = { title, year, rating: null, review: null, undatedReview: null };
      films.set(key, film);
    }
    return film;
  };

  // The order matters. Later files fill in or replace what earlier ones set,
  // and ratings.csv is read last because it holds the person's current rating.
  for (const row of rows(texts, "watched.csv", warnings)) {
    filmFor(row);
  }

  for (const file of ["diary.csv", "reviews.csv"] as const) {
    // Oldest first, so the newest rating and review win.
    const sorted = rows(texts, file, warnings).sort((a, b) =>
      (a["watched date"] || a["date"] || "").localeCompare(b["watched date"] || b["date"] || ""),
    );
    for (const row of sorted) {
      const film = filmFor(row);
      if (!film) continue;
      const value = rating(row["rating"]);
      if (value !== null) film.rating = value;
      if (row["review"]) film.review = row["review"];

      const watchedOn = parseDate(row["watched date"]);
      if (!watchedOn) {
        if (row["review"]) film.undatedReview = row["review"];
        continue;
      }
      // A review with a watched date is also in diary.csv. Keep one entry, with what either file says.
      const key = `${film.title.toLowerCase()}|${film.year ?? ""}|${watchedOn}`;
      const before = diary.get(key);
      const review = row["review"] || before?.review;
      const tags = [...(before?.tags ?? []), ...parseTags(row["tags"])];
      diary.set(key, {
        title: film.title,
        year: film.year,
        watchedOn,
        rewatch: row["rewatch"]?.toLowerCase() === "yes" || Boolean(before?.rewatch),
        rating: value ?? before?.rating ?? null,
        ...(review && { review }),
        ...(tags.length > 0 && { tags: [...new Set(tags)] }),
      });
    }
  }

  for (const row of rows(texts, "ratings.csv", warnings)) {
    const film = filmFor(row);
    if (!film) continue;
    const value = rating(row["rating"]);
    if (value !== null) film.rating = value;
  }

  if (badRatings > 0) {
    warnings.push(
      badRatings === 1
        ? `1 rating wasn’t between ${RATING_MIN} and ${RATING_MAX} and was skipped.`
        : `${badRatings} ratings weren’t between ${RATING_MIN} and ${RATING_MAX} and were skipped.`,
    );
  }

  return {
    films: [...films.values()],
    diary: [...diary.values()].sort((a, b) => a.watchedOn.localeCompare(b.watchedOn)),
    warnings,
  };
}

/** Unzips only the files we know, in memory, with a cap on total size. */
function readCsvFiles(zip: Uint8Array): Map<FileName, string> {
  let total = 0;
  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(zip, {
      // Called for each file before it is unpacked. Returning false skips it.
      filter(file) {
        if (!(FILES as readonly string[]).includes(file.name)) return false;
        total += file.originalSize;
        if (total > IMPORT_MAX_UNZIPPED_BYTES) {
          throw new ImportError("That export is too large to import.");
        }
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError("That zip can’t be read. Choose the export from Letterboxd as it came.");
  }

  const texts = new Map<FileName, string>();
  const decoder = new TextDecoder("utf-8");
  let actual = 0;
  for (const name of FILES) {
    const bytes = unzipped[name];
    if (!bytes) continue;
    // Check the real size too, in case the zip lied about it.
    actual += bytes.byteLength;
    if (actual > IMPORT_MAX_UNZIPPED_BYTES) {
      throw new ImportError("That export is too large to import.");
    }
    texts.set(name, decoder.decode(bytes));
  }
  return texts;
}

/** The rows of one file, or an empty list when the file is missing or unusable. */
function rows(
  texts: ReadonlyMap<FileName, string>,
  file: FileName,
  warnings: string[],
): Record<string, string>[] {
  const text = texts.get(file);
  if (text === undefined) return [];
  const records = parseCsvRecords(text);
  if (records.length > 0 && !("name" in records[0])) {
    warnings.push(`${file} has no Name column and was skipped.`);
    return [];
  }
  if (records.length > IMPORT_MAX_ROWS_PER_FILE) {
    warnings.push(`Only the first ${IMPORT_MAX_ROWS_PER_FILE.toLocaleString("en-US")} rows of ${file} were read.`);
    return records.slice(0, IMPORT_MAX_ROWS_PER_FILE);
  }
  return records;
}

/** The tags in a Tags cell, which lists them with commas between: "35mm, with friends". */
function parseTags(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag !== "");
}

function parseYear(raw: string | undefined): number | null {
  if (!raw || !/^\d{4}$/.test(raw)) return null;
  return Number(raw);
}

/** Returns the date when it is a real YYYY-MM-DD day, otherwise null. */
function parseDate(raw: string | undefined): string | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const date = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10) === raw ? raw : null;
}
