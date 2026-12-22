// Writes CSV text. The reading side is lib/letterboxd/csv.ts, and the tests read back what this writes.

export type CsvCell = string | number | boolean | undefined;

// A spreadsheet runs a cell that starts with one of these as a formula.
// A tab or a line break in front is skipped by some spreadsheets, so those count too.
const STARTS_A_FORMULA = /^[=+\-@\t\r\n]/;

/**
 * Text that a spreadsheet will show and never run. A cell that could be read
 * as a formula gets a single quote in front, which spreadsheets take to mean "this is text".
 */
export function guardFormula(text: string): string {
  return STARTS_A_FORMULA.test(text) ? `'${text}` : text;
}

/**
 * One cell as CSV. Text is guarded against formulas first. A cell with a comma,
 * a quote, a line break, or a space at either end is wrapped in quotes, and a
 * quote inside it is doubled. A number or a yes/no is written as it is, and nothing gives an empty cell.
 */
export function csvCell(value: CsvCell): string {
  if (value === undefined) return "";
  if (typeof value !== "string") return String(value);

  const text = guardFormula(value);
  return /[",\r\n]|^\s|\s$/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** A whole CSV file: the header, then one line per row. Lines end the way the CSV standard asks, with CR LF. */
export function toCsv(header: readonly string[], rows: readonly CsvCell[][]): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(",") + "\r\n").join("");
}
