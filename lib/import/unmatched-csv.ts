import { toCsv } from "@/lib/export/csv";

/** The columns of the file of films that were not found. A plain CSV the import screen can read back. */
export const UNMATCHED_CSV_HEADER = ["Title", "Year", "Rating"] as const;

/**
 * The films an import could not find, as a small CSV a person can keep: one row per film,
 * with its year and rating when the file had them. Text is guarded the way every CSV we write is.
 */
export function unmatchedCsv(films: { title: string; year: number | null; rating: number | null }[]): string {
  return toCsv(
    UNMATCHED_CSV_HEADER,
    films.map((film) => [film.title, film.year ?? undefined, film.rating ?? undefined]),
  );
}
