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
export const importedReviewSchema = z.object({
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

// The parser tells films apart by title and year, so the diary is looked up the same way.
const key = (film: { title: string; year: number | null }) => `${film.title.toLowerCase()}|${film.year ?? ""}`;

/** The last day each film was watched, by the film's title and year (see `whatTheySaid`). */
function lastWatchedDays(diary: ParsedExport["diary"]): Map<string, string> {
  const lastWatched = new Map<string, string>();
  for (const entry of diary) {
    const before = lastWatched.get(key(entry));
    if (!before || entry.watchedOn > before) lastWatched.set(key(entry), entry.watchedOn);
  }
  return lastWatched;
}

/** What the export says a person thought of each of its films, in the export's order. */
export function whatTheySaid(parsed: Pick<ParsedExport, "films" | "diary">): Pick<FilmToKeep, "rating" | "review" | "watchedOn">[] {
  const lastWatched = lastWatchedDays(parsed.diary);
  return parsed.films.map((film) => {
    const watchedOn = lastWatched.get(key(film));
    return {
      ...(film.rating !== null && { rating: film.rating }),
      ...(film.review !== null && { review: { text: film.review, visibility: "private" as const } }),
      ...(watchedOn && { watchedOn }),
    };
  });
}

/**
 * The films to keep from an export. `chosen` has one entry per film in the export, in
 * the same order: the TMDB film it was matched to, or null for a film to leave out.
 *
 * Two films in the export can turn out to be the same TMDB film. They become one film
 * here, and the first one's rating, review and watch date win where both have one.
 */
export function filmsToKeep(parsed: Pick<ParsedExport, "films" | "diary">, chosen: (MatchedFilm | null)[]): FilmToKeep[] {
  const lastWatched = lastWatchedDays(parsed.diary);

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
  /** Everything kept, after this import. The very same list as before when nothing changed. */
  kept: KeptFilm[];
  /** How many films this import added. */
  added: number;
  /** How many were kept already and now have a different rating, review or watch date. */
  updated: number;
  /** How many were kept already and are the same in this export, and so were left as they are. */
  alreadyKept: number;
  /** How many did not fit, because IMPORT_KEPT_FILMS_MAX films are kept. */
  noRoom: number;
  /** The updated films as they were before, so the update can be taken back. */
  before: KeptFilm[];
};

/** The parts of a kept film a newer export can change. */
function changesFrom(old: KeptFilm, film: FilmToKeep): Partial<KeptFilm> | null {
  const changes: Partial<KeptFilm> = {};
  if (film.rating !== undefined && film.rating !== old.rating) changes.rating = film.rating;
  if (film.review !== undefined && film.review.text !== old.review?.text) changes.review = film.review;
  if (film.watchedOn !== undefined && film.watchedOn !== old.watchedOn) changes.watchedOn = film.watchedOn;
  return Object.keys(changes).length === 0 ? null : changes;
}

/**
 * Merges an export's films into the ones already kept.
 *
 * A film that is not kept yet is added, under this import. A film that is kept already
 * stays under the import that first brought it, and takes the export's rating, review
 * and watch date where the export has one and it differs. What the export leaves empty
 * changes nothing, so an export with only part of the files in it cannot wipe a rating.
 * Bringing the same export twice changes nothing at all.
 */
export function keepFilms(kept: KeptFilm[], films: FilmToKeep[], importId: string, now: string): KeepResult {
  const at = new Map(kept.map((film, index) => [film.tmdbId, index]));
  const merged = [...kept];
  const before: KeptFilm[] = [];
  let added = 0;
  let alreadyKept = 0;
  let noRoom = 0;

  for (const film of films) {
    const index = at.get(film.tmdbId);
    if (index === undefined) {
      if (merged.length >= IMPORT_KEPT_FILMS_MAX) noRoom++;
      else {
        at.set(film.tmdbId, merged.length);
        merged.push({ ...film, importId, importedAt: now });
        added++;
      }
      continue;
    }
    const changes = changesFrom(merged[index], film);
    if (!changes) alreadyKept++;
    else {
      before.push(merged[index]);
      merged[index] = { ...merged[index], ...changes };
    }
  }

  const changed = added > 0 || before.length > 0;
  return { kept: changed ? merged : kept, added, updated: before.length, alreadyKept, noRoom, before };
}

/** The kept films with some of them put back as they were. A film that is no longer kept stays gone. */
export function restoreFilms(kept: KeptFilm[], before: KeptFilm[]): KeptFilm[] {
  const old = new Map(before.map((film) => [film.tmdbId, film]));
  return kept.some((film) => old.has(film.tmdbId)) ? kept.map((film) => old.get(film.tmdbId) ?? film) : kept;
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
