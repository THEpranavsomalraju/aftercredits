import { IMPORT_MAX_ROWS_PER_FILE } from "@/lib/config";
import { parseCsv } from "@/lib/letterboxd/csv";

/** A CSV file as a header and rows, with every column name in one plain form. */
export type Table = {
  /** The column names: see columnKey. */
  columns: string[];
  /** One object per row, keyed by column name. Every cell is trimmed. */
  rows: Record<string, string>[];
  /** True when the file had more rows than we read, and the rest were left out. */
  cut: boolean;
};

/** What the person is told when `cut` is true. */
export const ROWS_CUT = `Only the first ${IMPORT_MAX_ROWS_PER_FILE.toLocaleString("en-US")} rows were read.`;

/** A column name in the form names are compared in: "Your Rating", "your_rating" and "YourRating" are all "yourrating". */
export function columnKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Reads CSV text into a table. A file with no lines at all gives no columns. */
export function readTable(text: string): Table {
  const [header, ...lines] = parseCsv(text);
  if (!header) return { columns: [], rows: [], cut: false };

  const columns = header.map(columnKey);
  const rows = lines.slice(0, IMPORT_MAX_ROWS_PER_FILE).map((cells) => {
    const row: Record<string, string> = {};
    columns.forEach((column, index) => {
      // The first of two columns with one name wins.
      if (column !== "" && !(column in row)) row[column] = (cells[index] ?? "").trim();
    });
    return row;
  });
  return { columns, rows, cut: lines.length > IMPORT_MAX_ROWS_PER_FILE };
}

/** The first of these columns that the table has, or null. */
export function findColumn(table: Table, names: readonly string[]): string | null {
  return names.find((name) => table.columns.includes(name)) ?? null;
}

/** A four-digit year, or null. */
export function readYear(raw: string | undefined): number | null {
  return raw && /^\d{4}$/.test(raw) ? Number(raw) : null;
}

/** A real day written year-month-day, or null. A time after the day is ignored: "2026-03-01T10:00:00Z" gives "2026-03-01". */
export function readDay(raw: string | undefined): string | null {
  const day = raw?.match(/^(\d{4}-\d{2}-\d{2})(?:[T ].*)?$/)?.[1];
  if (!day) return null;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day ? day : null;
}
