import { z } from "zod";
import {
  RUNTIME_SHORT_UNDER_MINUTES,
  SAVED_FILMS_MAX,
  SAVED_TITLE_MAX_CHARS,
  TONIGHT_UP_TO_MINUTES,
} from "@/lib/config";
import type { Film } from "@/lib/films/types";

// The "Want to watch" list: the films a person saved to watch later.
// Everything here is a plain function of what it is given. Nothing reads the clock,
// the browser or the network, so "today" and the random number are always passed in.

const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

// Posters are drawn by next/image, which refuses any address that is not on TMDB's image server.
const TMDB_IMAGES = "https://image.tmdb.org/t/p/";

/**
 * One saved film. Besides the id and when it was saved, it carries the few
 * details needed to draw it, because a film saved from a crew screen may have
 * no page in our catalogue to look them up from.
 */
export const savedFilmSchema = z.object({
  /** The film's id in our catalogue. A film we have no page for gets "tmdb-" and its TMDB id. */
  filmId: z.string().min(1).max(64),
  /** When it was saved, as a full date and time: "2026-12-22T19:30:00.000Z". */
  savedAt: z.iso.datetime(),
  title: z.string().min(1).max(SAVED_TITLE_MAX_CHARS),
  /** True when /films/<filmId> exists, so the poster can link there. */
  inCatalogue: z.boolean(),
  year: z.number().int().optional(),
  /** Runtime in minutes, when known. */
  runtime: z.number().int().positive().optional(),
  /** The day it comes out, as year-month-day: "2027-03-14". */
  releaseDate: z.string().regex(DAY_SHAPE).optional(),
  poster: z.string().startsWith(TMDB_IMAGES).max(300).optional(),
  /** The block color for a film with no poster image. */
  accent: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  tmdbId: z.number().int().positive().optional(),
});

export type SavedFilm = z.infer<typeof savedFilmSchema>;

/** A film that can be saved: everything about it except the moment of saving. A person's own lists keep films this way too. */
export const filmToSaveSchema = savedFilmSchema.omit({ savedAt: true });

export type FilmToSave = z.infer<typeof filmToSaveSchema>;

/** What is needed to find a film on a list. */
export type FilmRef = Pick<SavedFilm, "filmId" | "tmdbId">;

/** The id a film gets when we have no page for it. */
export function idWithoutPage(tmdbId: number): string {
  return `tmdb-${tmdbId}`;
}

/** A film from our catalogue, as the list keeps it. */
export function filmToSave(film: Film): FilmToSave {
  return {
    filmId: film.id,
    title: film.title,
    inCatalogue: true,
    year: film.year,
    runtime: film.runtime > 0 ? film.runtime : undefined,
    poster: film.poster,
    accent: film.accent,
    tmdbId: film.tmdbId,
  };
}

// The same film can be saved from its own page (by our id) and from a crew screen (by TMDB's id).
export function isSameFilm(a: FilmRef, b: FilmRef): boolean {
  return a.filmId === b.filmId || (a.tmdbId !== undefined && a.tmdbId === b.tmdbId);
}

export function hasSaved(list: SavedFilm[], film: FilmRef): boolean {
  return list.some((saved) => isSameFilm(saved, film));
}

/** True when the list holds as many films as it may. */
export function isListFull(list: SavedFilm[]): boolean {
  return list.length >= SAVED_FILMS_MAX;
}

/**
 * The list with one more film, saved at `savedAt`. The same list comes back,
 * unchanged, when the film is already on it or the list is full.
 */
export function addSaved(list: SavedFilm[], film: FilmToSave, savedAt: string): SavedFilm[] {
  if (hasSaved(list, film) || isListFull(list)) return list;
  return [...list, { ...film, savedAt }];
}

/** The list without one film. The same list comes back when the film was not on it. */
export function removeSaved(list: SavedFilm[], film: FilmRef): SavedFilm[] {
  const kept = list.filter((saved) => !isSameFilm(saved, film));
  return kept.length === list.length ? list : kept;
}

/**
 * Reads a list as the browser kept it. Never throws: text that is not a list
 * gives an empty list, an entry that is not a saved film is dropped on its own,
 * and of too many entries only the newest saved are kept.
 */
export function parseSaved(text: string | null): SavedFilm[] {
  let kept: unknown;
  try {
    kept = JSON.parse(text ?? "null");
  } catch {
    return [];
  }
  if (!Array.isArray(kept)) return [];

  const films: SavedFilm[] = [];
  for (const entry of kept) {
    const parsed = savedFilmSchema.safeParse(entry);
    if (parsed.success && !hasSaved(films, parsed.data)) films.push(parsed.data);
  }
  return orderSaved(films, "saved").slice(0, SAVED_FILMS_MAX);
}

/** The ways the list can be ordered. The id is kept in the page, and the label is what people read. */
export const SAVED_ORDERS = [
  { id: "saved", label: "Date added" },
  { id: "runtime", label: "Runtime" },
  { id: "year", label: "Year" },
] as const;

export type SavedOrder = (typeof SAVED_ORDERS)[number]["id"];

/**
 * A copy of the list in one order: newest saved first, shortest first, or newest
 * year first. A film whose runtime or year is not known goes last, and films
 * that tie stay newest saved first.
 */
export function orderSaved(list: SavedFilm[], order: SavedOrder): SavedFilm[] {
  const newestSaved = (a: SavedFilm, b: SavedFilm) => b.savedAt.localeCompare(a.savedAt);

  return [...list].sort((a, b) => {
    if (order === "runtime") return (a.runtime ?? Infinity) - (b.runtime ?? Infinity) || newestSaved(a, b);
    if (order === "year") return (b.year ?? -Infinity) - (a.year ?? -Infinity) || newestSaved(a, b);
    return newestSaved(a, b);
  });
}

/**
 * True when the film is out on `today`, a year-month-day date. A film with a
 * release date is out from that day on. Without a date, a film with a year is
 * taken as out, and a film with neither is not out yet.
 */
export function isReleased(film: Pick<SavedFilm, "releaseDate" | "year">, today: string): boolean {
  if (film.releaseDate) return film.releaseDate <= today;
  return film.year !== undefined;
}

/**
 * Splits the list in two for `today`: the films that are out, in the order
 * given, and the films still to come, soonest first with the undated ones last.
 * Nothing is stored about which side a film is on, so a film crosses over on its release day.
 */
export function splitByRelease(list: SavedFilm[], today: string): { released: SavedFilm[]; upcoming: SavedFilm[] } {
  const released = list.filter((film) => isReleased(film, today));
  const upcoming = list
    .filter((film) => !isReleased(film, today))
    // "9999" sorts after every real date.
    .sort((a, b) => (a.releaseDate ?? "9999").localeCompare(b.releaseDate ?? "9999"));
  return { released, upcoming };
}

/** How much time there is tonight. */
export const TONIGHT_CHOICES = [
  { id: "short", label: `Under ${RUNTIME_SHORT_UNDER_MINUTES} minutes` },
  { id: "medium", label: `Up to ${TONIGHT_UP_TO_MINUTES / 60} hours` },
  { id: "any", label: "Any length" },
] as const;

export type TonightChoice = (typeof TONIGHT_CHOICES)[number]["id"];

/** True when the film fits the time. A film whose runtime is not known only fits "Any length". */
export function fitsTonight(film: Pick<SavedFilm, "runtime">, choice: TonightChoice): boolean {
  if (choice === "any") return true;
  if (film.runtime === undefined) return false;
  return choice === "short" ? film.runtime < RUNTIME_SHORT_UNDER_MINUTES : film.runtime <= TONIGHT_UP_TO_MINUTES;
}

/**
 * One film to watch tonight, or null when nothing fits.
 *
 * `released` is the films that are out (see splitByRelease). `random` gives a
 * number from 0 up to but not including 1, like Math.random. `lastFilmId` is the
 * film shown just before: it is not picked again while another film fits.
 */
export function pickForTonight(
  released: SavedFilm[],
  choice: TonightChoice,
  random: () => number,
  lastFilmId?: string,
): SavedFilm | null {
  const fitting = released.filter((film) => fitsTonight(film, choice));
  const fresh = fitting.filter((film) => film.filmId !== lastFilmId);
  const pool = fresh.length > 0 ? fresh : fitting;
  if (pool.length === 0) return null;

  // The Math.min guards against a random function that returns exactly 1.
  return pool[Math.min(Math.floor(random() * pool.length), pool.length - 1)];
}

/** How many films fit the time, so the window can say when there is no other film to draw. */
export function countFitting(released: SavedFilm[], choice: TonightChoice): number {
  return released.filter((film) => fitsTonight(film, choice)).length;
}

const writtenOut = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** A release day written out: "2027-03-14" becomes "14 March 2027". */
export function formatReleaseDate(day: string): string {
  return writtenOut.format(new Date(`${day}T00:00:00Z`));
}

/** The day on the person's own calendar, as year-month-day. `now` is passed in so this stays testable. */
export function localDay(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}
