import { z } from "zod";
import { IMPORT_KEPT_FILMS_MAX, IMPORT_TITLE_MAX_CHARS } from "@/lib/config";
import type { ParsedExport } from "@/lib/letterboxd/parse";
import { isValidRating } from "@/lib/reviews";
import type { MatchedFilm } from "./match";
import { logDetailsSchema } from "./sources/details";

// The films a person kept from an import.
// Everything here is a plain function of what it is given. Nothing reads the clock
// or makes an id, so an import's `importId` and the moment `now` are always passed in.

const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

// Posters are drawn by next/image, which refuses any address that is not on TMDB's image server.
const TMDB_IMAGES = "https://image.tmdb.org/t/p/";

/** What a person wrote about a film on Letterboxd. An imported review is always private. */
const importedReviewSchema = z.object({
  text: z.string().min(1),
  visibility: z.literal("private"),
});

/** One film as it is about to be kept: the TMDB film, and what the export says the person thought of it. */
export const filmToKeepSchema = z.object({
  tmdbId: z.number().int().positive(),
  /** TMDB's title for the film. */
  title: z.string().min(1).max(IMPORT_TITLE_MAX_CHARS),
  year: z.number().int().optional(),
  poster: z.string().startsWith(TMDB_IMAGES).max(300).optional(),
  rating: z.number().refine(isValidRating).optional(),
  review: importedReviewSchema.optional(),
  /** The last day the export says they watched it, as year-month-day. */
  watchedOn: z.string().regex(DAY_SHAPE).optional(),
  /** The details of the log it came from. Only a film restored from our own download has them. */
  log: logDetailsSchema.optional(),
});

export type FilmToKeep = z.infer<typeof filmToKeepSchema>;

/** One kept film. It remembers which import brought it, so that import can be undone. */
export const keptFilmSchema = filmToKeepSchema.extend({
  importId: z.string().min(1).max(64),
  /** When it was kept, as a full date and time: "2026-12-22T19:30:00.000Z". */
  importedAt: z.iso.datetime(),
});

export type KeptFilm = z.infer<typeof keptFilmSchema>;

/**
 * The films to keep from an export. `chosen` has one entry per film in the export, in
 * the same order: the TMDB film it was matched to, or null for a film to leave out.
 *
 * Two films in the export can turn out to be the same TMDB film. They become one film
 * here, and the first one's rating, review and watch date win where both have one.
 */
export function filmsToKeep(parsed: Pick<ParsedExport, "films" | "diary">, chosen: (MatchedFilm | null)[]): FilmToKeep[] {
  // The parser tells films apart by title and year, so the diary is looked up the same way.
  const key = (film: { title: string; year: number | null }) => `${film.title.toLowerCase()}|${film.year ?? ""}`;
  const lastWatched = new Map<string, string>();
  for (const entry of parsed.diary) {
    const before = lastWatched.get(key(entry));
    if (!before || entry.watchedOn > before) lastWatched.set(key(entry), entry.watchedOn);
  }

  const byTmdbId = new Map<number, FilmToKeep>();
  parsed.films.forEach((film, index) => {
    const match = chosen[index];
    if (!match) return;

    const watchedOn = lastWatched.get(key(film));
    const mine: FilmToKeep = {
      ...match,
      ...(film.rating !== null && { rating: film.rating }),
      ...(film.review !== null && { review: { text: film.review, visibility: "private" } }),
      ...(watchedOn && { watchedOn }),
    };
    const already = byTmdbId.get(match.tmdbId);
    // Spread in this order, the film seen first wins and the later one only fills its gaps.
    byTmdbId.set(match.tmdbId, already ? { ...mine, ...already } : mine);
  });
  return [...byTmdbId.values()];
}

export type KeepResult = {
  /** Everything kept, after this import. The very same list as before when nothing was added. */
  kept: KeptFilm[];
  /** How many films this import added. */
  added: number;
  /** How many were kept already, from an earlier import, and so were left as they are. */
  alreadyKept: number;
  /** How many did not fit, because IMPORT_KEPT_FILMS_MAX films are kept. */
  noRoom: number;
};

/**
 * Adds an import's films to the ones already kept. A film that is already kept is
 * not added again, so bringing the same export twice changes nothing.
 */
export function keepFilms(kept: KeptFilm[], films: FilmToKeep[], importId: string, now: string): KeepResult {
  const have = new Set(kept.map((film) => film.tmdbId));
  const fresh: KeptFilm[] = [];
  let alreadyKept = 0;
  let noRoom = 0;

  for (const film of films) {
    if (have.has(film.tmdbId)) alreadyKept++;
    else if (kept.length + fresh.length >= IMPORT_KEPT_FILMS_MAX) noRoom++;
    else {
      have.add(film.tmdbId);
      fresh.push({ ...film, importId, importedAt: now });
    }
  }

  return { kept: fresh.length === 0 ? kept : [...kept, ...fresh], added: fresh.length, alreadyKept, noRoom };
}

/** The kept films without the ones a given import added. The same list comes back when it added none. */
export function undoImport(kept: KeptFilm[], importId: string): KeptFilm[] {
  const rest = kept.filter((film) => film.importId !== importId);
  return rest.length === kept.length ? kept : rest;
}

/** The most recent import that still has films kept, and how many, or null when nothing is kept. */
export function latestImport(kept: KeptFilm[]): { importId: string; count: number } | null {
  if (kept.length === 0) return null;
  const newest = kept.reduce((a, b) => (b.importedAt > a.importedAt ? b : a));
  return { importId: newest.importId, count: kept.filter((film) => film.importId === newest.importId).length };
}

/**
 * Reads the kept films as the browser kept them. Never throws: text that is not a list
 * gives no films, an entry that is not a kept film is dropped on its own, and a film is never there twice.
 */
export function parseKept(text: string | null): KeptFilm[] {
  let stored: unknown;
  try {
    stored = JSON.parse(text ?? "null");
  } catch {
    return [];
  }
  if (!Array.isArray(stored)) return [];

  const films: KeptFilm[] = [];
  const have = new Set<number>();
  for (const entry of stored) {
    const parsed = keptFilmSchema.safeParse(entry);
    if (!parsed.success || have.has(parsed.data.tmdbId)) continue;
    have.add(parsed.data.tmdbId);
    films.push(parsed.data);
  }
  return films.slice(0, IMPORT_KEPT_FILMS_MAX);
}

/** The part of a log made on this site that the merge rule looks at. */
export type SiteLog = { rating?: number };

/**
 * The rating to show for a film that may be rated in both places.
 *
 * THE MERGE RULE: a rating made on this site always beats an imported one. The
 * imported rating only shows for a film the person has not rated here, and that
 * includes a film they logged here without a rating.
 *
 * Logs made here are not stored yet (#21). When they are, this is the one place the two meet.
 */
export function ratingToShow(
  imported: Pick<KeptFilm, "rating"> | undefined,
  site: SiteLog | undefined,
): { rating: number; from: "site" | "import" } | null {
  if (site?.rating !== undefined) return { rating: site.rating, from: "site" };
  if (imported?.rating !== undefined) return { rating: imported.rating, from: "import" };
  return null;
}
