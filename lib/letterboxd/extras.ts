import { IMPORT_MAX_ROWS_PER_FILE } from "../config";
import { parseCsv, parseCsvRecords } from "./csv";

// The parts of an export besides the films a person logged: the films they saved
// for later, and the lists they made. Everything here turns text into plain data.

/** A film as these files name it. */
export type NamedFilm = {
  title: string;
  /** Null when the file has no year for the film. */
  year: number | null;
};

/** One film in an exported list. */
export type ImportedListFilm = NamedFilm & {
  /** What the person wrote beside the film. "" when they wrote nothing. */
  note: string;
};

export type ImportedList = {
  /** "" when the file does not name the list. */
  name: string;
  description: string;
  /** The list's own address on Letterboxd, when the file has one. Only used to tell two lists apart. */
  url: string;
  /** The films, in the list's order. */
  films: ImportedListFilm[];
};

function parseYear(raw: string | undefined): number | null {
  return raw && /^\d{4}$/.test(raw) ? Number(raw) : null;
}

/** How two films are told apart: by title and year, the same way the export parser does it. */
export function filmKey(film: NamedFilm): string {
  return `${film.title.toLowerCase()}|${film.year ?? ""}`;
}

/**
 * Reads watchlist.csv, the films a person saved for later. Expected columns:
 * Date, Name, Year, Letterboxd URI. Only Name and Year are used. A file with
 * no Name column gives no films, and a film is never there twice.
 */
export function parseWatchlist(text: string): NamedFilm[] {
  const films = new Map<string, NamedFilm>();
  for (const row of parseCsvRecords(text).slice(0, IMPORT_MAX_ROWS_PER_FILE)) {
    const title = row["name"];
    if (!title) continue;
    const film = { title, year: parseYear(row["year"]) };
    if (!films.has(filmKey(film))) films.set(filmKey(film), film);
  }
  return [...films.values()];
}

/**
 * Reads one file from the export's lists/ folder, or returns null when it cannot be read as a list.
 *
 * THE LAYOUT IS ASSUMED, from memory, and has not been checked against a real export:
 *
 *     Letterboxd list export v7
 *     Date,Name,Tags,URL,Description
 *     2024-03-02,Films to rewatch,,https://boxd.it/xxxx,Ones worth a second look
 *
 *     Position,Name,Year,URL,Description
 *     1,A Quiet Orbit,2019,https://boxd.it/aaaa,The ending
 *
 * So this reads it loosely. The films start under the first row that has both a
 * Name and a Year cell, wherever that row is. The list's own name and description
 * come from a row above it that has a Name cell, and the row after that one. A file
 * with only the films table still reads, as a list with no name. Columns are found
 * by name, so their order and any extra ones do not matter.
 *
 * Null means there is no films table, or it has no films in it.
 */
export function parseListFile(text: string): ImportedList | null {
  const rows = parseCsv(text).slice(0, IMPORT_MAX_ROWS_PER_FILE);
  const cells = (row: string[]) => row.map((cell) => cell.trim().toLowerCase());

  const filmsHeaderAt = rows.findIndex((row) => cells(row).includes("name") && cells(row).includes("year"));
  if (filmsHeaderAt === -1) return null;

  /** A row as an object keyed by the header's names. */
  const record = (header: string[], row: string[] | undefined): Record<string, string> =>
    Object.fromEntries(cells(header).map((name, index) => [name, (row?.[index] ?? "").trim()]));

  const aboutHeaderAt = rows.findIndex((row, index) => index < filmsHeaderAt - 1 && cells(row).includes("name"));
  const about = aboutHeaderAt === -1 ? {} : record(rows[aboutHeaderAt], rows[aboutHeaderAt + 1]);

  const films = new Map<string, ImportedListFilm>();
  for (const row of rows.slice(filmsHeaderAt + 1)) {
    const film = record(rows[filmsHeaderAt], row);
    if (!film["name"]) continue;
    const named = { title: film["name"], year: parseYear(film["year"]), note: film["description"] ?? "" };
    if (!films.has(filmKey(named))) films.set(filmKey(named), named);
  }
  if (films.size === 0) return null;

  return {
    name: about["name"] ?? "",
    description: about["description"] ?? "",
    url: about["url"] ?? "",
    films: [...films.values()],
  };
}
