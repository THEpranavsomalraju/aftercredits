import { FILM_PREMIERE_NOTE_MAX_LENGTH } from "@/lib/config";
import type { FilmPremiere } from "@/lib/films/types";

// Finds the festival a film was first shown at, from TMDB's list of its release dates.
// TMDB gives each release a type and a free-text note. A premiere's note often names the festival.

/** One release of a film in one country, as TMDB lists it. */
export type Release = {
  /** TMDB's number for the kind of release. 1 is a premiere, 3 is the film opening in cinemas. */
  type: number;
  /** The day, as year-month-day: "1954-08-22". */
  date: string;
  /** Whatever the person who added it wrote: "Venice Film Festival", "Los Angeles, California", "DVD". */
  note: string;
};

// TMDB's number for a premiere.
const PREMIERE = 1;

/**
 * The big festivals, each with the ways people write its name in a note.
 * The first one that matches wins, so the two Cannes side programs come before Cannes itself.
 * A city alone ("Berlin", "Toronto", "London") is not enough, because films also have ordinary premieres there.
 * The notes are compared in lower case and without accents.
 */
const FESTIVALS: [name: string, writtenAs: RegExp][] = [
  ["Directors' Fortnight, Cannes", /fortnight|quinzaine/],
  ["Critics' Week, Cannes", /critics'? week|semaine de la critique/],
  ["Cannes Film Festival", /\bcannes\b/],
  ["Venice Film Festival", /\bvenice\b|\bvenezia\b|\bmostra\b/],
  ["Berlin International Film Festival", /\bberlinale\b|\bberlin (international )?film festival\b/],
  ["Toronto International Film Festival", /\btiff\b|\btoronto (international )?film festival\b/],
  ["Sundance Film Festival", /\bsundance\b/],
  ["Telluride Film Festival", /\btelluride\b/],
  ["New York Film Festival", /\bnyff\b|\bnew york film festival\b/],
  ["Locarno Film Festival", /\blocarno\b/],
  ["San Sebastián Film Festival", /\bsan sebastian\b|\bdonostia\b/],
  ["International Film Festival Rotterdam", /\biffr\b|\brotterdam\b/],
  ["South by Southwest", /\bsxsw\b|\bsouth by southwest\b/],
  ["Tribeca Film Festival", /\btribeca\b/],
  ["Busan International Film Festival", /\bbusan\b|\bpusan\b/],
  ["Karlovy Vary International Film Festival", /\bkarlovy vary\b/],
  ["BFI London Film Festival", /\blff\b|\blondon film festival\b/],
];

/**
 * The festival a note names. A big festival gets its usual name, however the note spells it.
 * Any other note that says "festival" is given as written. "" when the note names no festival.
 */
export function festivalName(note: string): string {
  const written = note.trim();
  // Splitting letters from their accents, then dropping the accents, turns "Sebastián" into "sebastian".
  const plain = written
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  const known = FESTIVALS.find(([, writtenAs]) => writtenAs.test(plain));
  if (known) return known[0];
  if (plain.includes("festival") && written.length <= FILM_PREMIERE_NOTE_MAX_LENGTH) return written;
  return "";
}

/**
 * The festival where a film was first shown, and the day.
 *
 * This is the earliest premiere whose note names a festival, and only when nothing came before it.
 * A film that opened in cinemas first, or had a city premiere first, did not premiere at the festival
 * it played later, so it gives undefined. So does a film with no festival in its notes.
 */
export function festivalPremiere(releases: Release[]): FilmPremiere | undefined {
  let first: FilmPremiere | undefined;
  for (const release of releases) {
    if (release.type !== PREMIERE) continue;
    const festival = festivalName(release.note);
    if (festival === "") continue;
    // Dates written as year-month-day sort the same as text and as days.
    if (first === undefined || release.date < first.date) first = { festival, date: release.date };
  }
  if (first === undefined) return undefined;

  const firstDate = first.date;
  const somethingCameBefore = releases.some((release) => release.date < firstDate);
  return somethingCameBefore ? undefined : first;
}
