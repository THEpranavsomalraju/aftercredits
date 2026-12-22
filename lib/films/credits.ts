import type { FilmDetails } from "./types";

/** One line of the credits block on a film page: "Cinematography", "Roger Deakins". */
export type CreditRow = { label: string; value: string };

/**
 * The credits block of a film page, top to bottom.
 * A row with nothing to say is left out, so a film with no details gives no rows.
 */
export function creditRows(details: FilmDetails | undefined): CreditRow[] {
  if (!details) return [];

  const rows: CreditRow[] = [
    { label: "Cinematography", value: details.cinematography.join(", ") },
    { label: "Editing", value: details.editing.join(", ") },
    { label: "Music", value: details.music.join(", ") },
    { label: "Written by", value: details.writing.join(", ") },
    { label: "Cast", value: details.cast.join(", ") },
    { label: details.countries.length > 1 ? "Countries" : "Country", value: details.countries.join(", ") },
    { label: "Language", value: details.language },
    { label: "Original title", value: details.originalTitle },
  ];
  return rows.filter((row) => row.value !== "");
}
