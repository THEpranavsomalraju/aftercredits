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
    if (first === undefined || release.date < first.date) first = { place: festival, date: release.date };
  }
  if (first === undefined) return undefined;

  const firstDate = first.date;
  const somethingCameBefore = releases.some((release) => release.date < firstDate);
  return somethingCameBefore ? undefined : first;
}

/**
 * The earliest showing TMDB calls a premiere, with its note as written when the note is short enough to be
 * a place: "New York City, New York". This is not yet something to show: see confirmedPremiere.
 */
export function earliestPremiere(releases: Release[]): FilmPremiere | undefined {
  let first: Release | undefined;
  for (const release of releases) {
    if (release.type !== PREMIERE) continue;
    if (first === undefined || release.date < first.date) first = release;
  }
  if (first === undefined) return undefined;

  const note = first.note.trim();
  return { place: note.length <= FILM_PREMIERE_NOTE_MAX_LENGTH ? note : "", date: first.date };
}

/**
 * A premiere that two sources agree on: TMDB's earliest premiere, when the first release date in the film's
 * Wikipedia article is the same day. This finds the premieres festivalPremiere will not show, where the film
 * was first shown in a city and not at a festival, or where TMDB lists some stray release before it.
 *
 * The place is the festival either source names, else TMDB's note, else what Wikipedia writes after the date.
 * Undefined when the days differ, or when neither source names a place.
 */
export function confirmedPremiere(
  earliest: FilmPremiere | undefined,
  wikipedia: { date: string; place: string } | undefined,
): FilmPremiere | undefined {
  if (!earliest || !wikipedia || earliest.date !== wikipedia.date) return undefined;
  // Wikipedia writes a festival by its city alone: "Venice", "Cannes", "Telluride".
  const festival = festivalName(earliest.place) || festivalName(wikipedia.place);
  const place = festival || earliest.place || wikipedia.place;
  return place === "" ? undefined : { place, date: earliest.date };
}

/**
 * The premiere to show, once the film's Wikipedia article has been read.
 *
 * "shown" is the festival premiere the page already has from TMDB. It stays, with one exception: when a film
 * played two festivals on its first day, TMDB lists them in no order. If Wikipedia's first release is that
 * same day and names a different festival, that one is the premiere (Venice, not Toronto, for Nomadland).
 * With no festival premiere from TMDB, this is the premiere the two sources agree on, if there is one.
 */
export function checkedPremiere(
  shown: FilmPremiere | undefined,
  earliest: FilmPremiere | undefined,
  wikipedia: { date: string; place: string } | undefined,
): FilmPremiere | undefined {
  if (!shown) return confirmedPremiere(earliest, wikipedia);
  if (!wikipedia || wikipedia.date !== shown.date) return shown;

  const other = festivalName(wikipedia.place);
  // "Cannes" is not a different festival from "Critics' Week, Cannes": TMDB is only being more exact.
  const sameFestival = shown.place.toLowerCase().includes(wikipedia.place.trim().toLowerCase());
  return other !== "" && other !== shown.place && !sameFestival ? { place: other, date: shown.date } : shown;
}
