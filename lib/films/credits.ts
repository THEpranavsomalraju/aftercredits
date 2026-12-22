import type { CrewMember, CrewRole } from "./crew";
import type { FilmDetails } from "./types";

/**
 * One line of the credits block on a film page: "Cinematography", "Roger Deakins".
 * A crew line also carries its people and their role, so each name can open that person's films.
 */
export type CreditRow = {
  label: string;
  /** The whole line as plain text. */
  value: string;
  crew?: { role: CrewRole; people: CrewMember[] };
};

/**
 * The credits block of a film page, top to bottom.
 * A row with nothing to say is left out, so a film with no details gives no rows.
 */
export function creditRows(details: FilmDetails | undefined): CreditRow[] {
  if (!details) return [];

  const rows: CreditRow[] = [
    crewRow("Cinematography", "cinematography", details.cinematography),
    crewRow("Editing", "editing", details.editing),
    crewRow("Music", "music", details.music),
    crewRow("Written by", "writing", details.writing),
    { label: "Cast", value: details.cast.join(", ") },
    { label: details.countries.length > 1 ? "Countries" : "Country", value: details.countries.join(", ") },
    { label: "Language", value: details.language },
    { label: "Original title", value: details.originalTitle },
    { label: "Aspect ratio", value: details.aspectRatio ?? "" },
    { label: "Picture", value: details.colour ?? "" },
  ];
  return rows.filter((row) => row.value !== "");
}

function crewRow(label: string, role: CrewRole, people: CrewMember[]): CreditRow {
  return { label, value: people.map((person) => person.name).join(", "), crew: { role, people } };
}

/** True when the credits block shows something from Wikidata, so the page can say where it came from. */
export function showsWikidata(details: FilmDetails | undefined): boolean {
  return Boolean(details?.aspectRatio || details?.colour);
}
