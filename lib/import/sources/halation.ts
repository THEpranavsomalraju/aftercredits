import { z } from "zod";
import {
  APP_NAME,
  EXPORT_FORMAT_VERSION,
  IMPORT_MAX_ROWS_PER_FILE,
  IMPORT_TITLE_MAX_CHARS,
  LOG_VERSION_NOTE_MAX_CHARS,
  LOG_WATCHED_WITH_MAX_CHARS,
  LOG_WHERE_MAX_CHARS,
  REVIEW_MAX_CHARS,
} from "@/lib/config";
import { formatCount, formatFilmCount, formatFullDate } from "@/lib/format";
import type { MatchedFilm } from "@/lib/import/match";
import type { FilmToKeep } from "@/lib/import/model";
import { ImportError, type ImportedDiaryEntry } from "@/lib/letterboxd/parse";
import { parseLists } from "@/lib/lists/model";
import { cutSchema, howWatchedSchema } from "@/lib/logs/log";
import { isValidRating } from "@/lib/reviews";
import { parseSaved } from "@/lib/saved/model";
import type { LogDetails } from "./details";
import { readDay } from "./table";
import type { ChosenFile, SourceFilm } from "./types";

// Reading our own download back: the halation.json that "Download everything" writes (lib/export/build.ts).
// The file has been on someone's disk, so nothing in it is trusted. Every part is checked again here.

/** The outside of the file. What is inside each list is checked one entry at a time, so one bad entry loses only itself. */
const fileSchema = z.object({
  formatVersion: z.number().int().positive(),
  exportedAt: z.string().optional(),
  logs: z.array(z.unknown()).optional(),
  wantToWatch: z.array(z.unknown()).optional(),
  lists: z.array(z.unknown()).optional(),
});

/** A short written detail: trimmed and cut to its limit. Anything that is not text, or is empty, counts as not there. */
const detail = (max: number) =>
  z
    .string()
    .transform((text) => text.trim().slice(0, max) || undefined)
    .optional()
    .catch(undefined);

const flag = z.boolean().optional().catch(undefined);

/** One log as the download writes it (ExportLog). The film and the day are needed. A detail that cannot be read is dropped on its own. */
const logSchema = z.object({
  title: z.string().trim().max(IMPORT_TITLE_MAX_CHARS),
  year: z.number().int().min(1000).max(9999).optional().catch(undefined),
  tmdbId: z.number().int().positive().optional().catch(undefined),
  watchedOn: z.string(),
  rating: z.number().refine(isValidRating).optional().catch(undefined),
  text: z.string().max(REVIEW_MAX_CHARS).optional().catch(undefined),
  howWatched: howWatchedSchema.optional().catch(undefined),
  cut: cutSchema.optional().catch(undefined),
  versionNote: detail(LOG_VERSION_NOTE_MAX_CHARS),
  where: detail(LOG_WHERE_MAX_CHARS),
  watchedWith: detail(LOG_WATCHED_WITH_MAX_CHARS),
  didNotFinish: flag,
  onlyMe: flag,
  spoilers: flag,
});

type FileLog = z.infer<typeof logSchema>;

/** A log's details as a kept film carries them. Anything not set is left out, so a log with none gives nothing. */
function detailsOf(log: FileLog): LogDetails | undefined {
  const written = (log.text ?? "").trim() !== "";
  const details: LogDetails = {
    ...(log.howWatched && { howWatched: log.howWatched }),
    ...(log.cut && { cut: log.cut }),
    ...(log.versionNote && { versionNote: log.versionNote }),
    ...(log.where && { where: log.where }),
    ...(log.watchedWith && { watchedWith: log.watchedWith }),
    ...(log.didNotFinish && { didNotFinish: true }),
    ...(log.onlyMe && { onlyMe: true }),
    // The mark is about the words, so a log with nothing written cannot carry it.
    ...(log.spoilers && written && { spoilers: true }),
  };
  return Object.keys(details).length > 0 ? details : undefined;
}

/**
 * Reads the text of a halation.json. Throws an ImportError, with a message safe to show, when it is
 * not one, when it was written by a newer version than this one, or when there is nothing in it.
 *
 * A film is kept once however many times it was logged, so the newest log of each film gives its
 * rating, its words and its details. Every log's day still counts toward the years watched.
 * A log with a TMDB id is already matched. One without is looked up by title and year like any other film.
 */
export function readHalationJson(text: string): ChosenFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError(`That ${APP_NAME} download could not be read. Download it again from your profile.`);
  }

  const file = fileSchema.safeParse(data);
  if (!file.success) {
    throw new ImportError(`That file is not a ${APP_NAME} download. It should be the zip from "Download everything" on your profile.`);
  }
  if (file.data.formatVersion > EXPORT_FORMAT_VERSION) {
    throw new ImportError(
      `That download was made by a newer version of ${APP_NAME} than this one, so it cannot be read here. Nothing was changed.`,
    );
  }

  const logs: FileLog[] = [];
  let unreadable = 0;
  for (const entry of (file.data.logs ?? []).slice(0, IMPORT_MAX_ROWS_PER_FILE)) {
    const log = logSchema.safeParse(entry);
    // A log whose film we no longer had when it was downloaded has no title and no id, so there is nothing to find it by.
    if (log.success && readDay(log.data.watchedOn) && (log.data.title !== "" || log.data.tmdbId)) logs.push(log.data);
    else unreadable++;
  }
  // Newest first, so the first log seen of a film is its latest.
  logs.sort((a, b) => b.watchedOn.localeCompare(a.watchedOn));

  const films = new Map<string, SourceFilm>();
  const diary: ImportedDiaryEntry[] = [];
  for (const log of logs) {
    const title = log.title || `Film ${log.tmdbId}`;
    const year = log.year ?? null;
    const key = log.tmdbId ? `tmdb:${log.tmdbId}` : `${title.toLowerCase()}|${year ?? ""}`;
    const seen = films.has(key);
    diary.push({ title, year, watchedOn: log.watchedOn, rewatch: false, rating: log.rating ?? null });
    if (seen) continue;

    const known: MatchedFilm | undefined = log.tmdbId ? { tmdbId: log.tmdbId, title, ...(log.year && { year: log.year }) } : undefined;
    const details = detailsOf(log);
    const words = (log.text ?? "").trim();
    films.set(key, {
      title,
      year,
      rating: log.rating ?? null,
      review: words === "" ? null : (log.text as string),
      ...(known && { known }),
      ...(details && { log: details }),
    });
  }
  // Oldest first, like every other source. An entry is a rewatch when the same film has an earlier one.
  diary.reverse();
  const watched = new Set<string>();
  for (const entry of diary) {
    const key = `${entry.title.toLowerCase()}|${entry.year ?? ""}`;
    entry.rewatch = watched.has(key);
    watched.add(key);
  }

  // The same checks the browser's own stores run on what they kept: lib/saved/model.ts and lib/lists/model.ts.
  const wantToWatch = parseSaved(JSON.stringify(file.data.wantToWatch ?? []));
  const lists = parseLists(JSON.stringify(file.data.lists ?? []));

  if (films.size === 0 && wantToWatch.length === 0 && lists.length === 0) {
    throw new ImportError(`That ${APP_NAME} download has nothing in it, so there is nothing to put back.`);
  }

  const day = readDay(file.data.exportedAt);
  const about = [day ? `This is a ${APP_NAME} download from ${formatFullDate(day)}.` : `This is a ${APP_NAME} download.`];
  if (logs.length > films.size) {
    about.push(
      `It has ${formatCount(logs.length)} logs of ${formatFilmCount(films.size)}. Each film is kept once, with the details of your latest log of it.`,
    );
  }
  const extras = extrasLine(wantToWatch.length, lists.length);
  if (extras) about.push(extras);

  const warnings: string[] = [];
  if (unreadable > 0) {
    warnings.push(unreadable === 1 ? "1 log could not be read, so it was skipped." : `${formatCount(unreadable)} logs could not be read, so they were skipped.`);
  }

  return {
    kind: "halation",
    parsed: { films: [...films.values()], diary, warnings },
    about,
    ...((wantToWatch.length > 0 || lists.length > 0) && { extras: { wantToWatch, lists } }),
  };
}

/** "It also holds 3 films you want to watch and 2 lists. They come back when you keep it." */
function extrasLine(saved: number, lists: number): string | null {
  const parts = [
    saved > 0 ? `${formatFilmCount(saved)} you want to watch` : "",
    lists > 0 ? (lists === 1 ? "1 list" : `${formatCount(lists)} lists`) : "",
  ].filter(Boolean);
  if (parts.length === 0) return null;
  const they = saved + lists === 1 ? "It comes" : "They come";
  return `It also holds ${parts.join(" and ")}. ${they} back when you press the button below.`;
}

/**
 * The films to keep, each with the details of the log it came from. `films` and `chosen` are
 * the file's films and what each was matched to, in the same order. Two of the file's films that
 * turned out to be one TMDB film give that film the first one's details, as with ratings.
 */
export function withLogDetails(toKeep: FilmToKeep[], films: SourceFilm[], chosen: (MatchedFilm | null)[]): FilmToKeep[] {
  const details = new Map<number, LogDetails>();
  films.forEach((film, index) => {
    const match = chosen[index];
    if (match && film.log && !details.has(match.tmdbId)) details.set(match.tmdbId, film.log);
  });
  if (details.size === 0) return toKeep;
  return toKeep.map((film) => {
    const log = details.get(film.tmdbId);
    return log ? { ...film, log } : film;
  });
}
