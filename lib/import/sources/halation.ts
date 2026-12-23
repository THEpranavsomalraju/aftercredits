import { z } from "zod";
import {
  APP_NAME,
  EXPORT_FORMAT_VERSION,
  IMPORT_MAX_ROWS_PER_FILE,
  IMPORT_TITLE_MAX_CHARS,
  LOG_VERSION_NOTE_MAX_CHARS,
  LOG_WATCHED_WITH_MAX_CHARS,
  LOG_WHERE_MAX_CHARS,
  LOG_STORED_TEXT_MAX_CHARS,
} from "@/lib/config";
import { formatCount, formatFilmCount, formatFullDate } from "@/lib/format";
import type { MatchedFilm } from "@/lib/import/match";
import type { FileEntry } from "@/lib/import/model";
import { ImportError, type ImportedDiaryEntry } from "@/lib/letterboxd/parse";
import { parseLists } from "@/lib/lists/model";
import { cutSchema, howWatchedSchema } from "@/lib/logs/log";
import { isValidRating } from "@/lib/reviews";
import { parseSaved } from "@/lib/saved/model";
import { tidyTags } from "@/lib/logs/mine";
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

/** One log as the download writes it (ExportLog). The film is needed. A detail that cannot be read is dropped on its own. */
const logSchema = z.object({
  id: z.string().min(1).max(64).optional().catch(undefined),
  title: z.string().trim().max(IMPORT_TITLE_MAX_CHARS),
  year: z.number().int().min(1000).max(9999).optional().catch(undefined),
  tmdbId: z.number().int().positive().optional().catch(undefined),
  poster: z.string().startsWith("https://image.tmdb.org/t/p/").max(300).optional().catch(undefined),
  /** Missing or "" for a log with no watch date. */
  watchedOn: z.string().optional(),
  rating: z.number().refine(isValidRating).optional().catch(undefined),
  text: z.string().max(LOG_STORED_TEXT_MAX_CHARS).optional().catch(undefined),
  howWatched: howWatchedSchema.optional().catch(undefined),
  cut: cutSchema.optional().catch(undefined),
  versionNote: detail(LOG_VERSION_NOTE_MAX_CHARS),
  where: detail(LOG_WHERE_MAX_CHARS),
  watchedWith: detail(LOG_WATCHED_WITH_MAX_CHARS),
  didNotFinish: flag,
  onlyMe: flag,
  spoilers: flag,
  rewatch: flag,
  unpublished: flag,
  tags: z.array(z.string()).optional().catch(undefined),
  loggedAt: z.iso.datetime().optional().catch(undefined),
});

type FileLog = z.infer<typeof logSchema>;

/** A log from the file as the log it was. Anything not set is left out. */
function entryOf(log: FileLog, watchedOn: string | null): FileEntry {
  const text = log.text ?? "";
  const written = text.trim() !== "";
  const tags = tidyTags(log.tags ?? []);
  return {
    ...(log.id && { id: log.id }),
    ...(log.loggedAt && { loggedAt: log.loggedAt }),
    ...(watchedOn && { watchedOn }),
    ...(log.rating !== undefined && { rating: log.rating }),
    text: written ? text : "",
    ...(log.howWatched && { howWatched: log.howWatched }),
    ...(log.cut && { cut: log.cut }),
    ...(log.versionNote && { versionNote: log.versionNote }),
    ...(log.where && { where: log.where }),
    ...(log.watchedWith && { watchedWith: log.watchedWith }),
    ...(log.didNotFinish && { didNotFinish: true as const }),
    ...(log.onlyMe && { onlyMe: true as const }),
    // These two marks are about the words, so a log with nothing written cannot carry them.
    ...(log.spoilers && written && { spoilers: true as const }),
    ...(log.unpublished && written && { unpublished: true as const }),
    ...(log.rewatch && { rewatch: true as const }),
    ...(tags.length > 0 && { tags }),
  };
}

/**
 * Reads the text of a halation.json. Throws an ImportError, with a message safe to show, when it is
 * not one, when it was written by a newer version than this one, or when there is nothing in it.
 *
 * Every log comes back as the log it was: its day, rating, words, details, tags, and whether its
 * words are published or kept private. A log with a TMDB id is already matched. One without is
 * looked up by title and year like any other film.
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

  const logs: { log: FileLog; watchedOn: string | null }[] = [];
  let unreadable = 0;
  for (const entry of (file.data.logs ?? []).slice(0, IMPORT_MAX_ROWS_PER_FILE)) {
    const log = logSchema.safeParse(entry);
    const day = log.success ? (log.data.watchedOn ?? "") : "";
    // A day that is written must be a real one. A log whose film we no longer had when it was
    // downloaded has no title and no id, so there is nothing to find it by.
    if (log.success && (day === "" || readDay(day)) && (log.data.title !== "" || log.data.tmdbId)) {
      logs.push({ log: log.data, watchedOn: day === "" ? null : readDay(day) });
    } else unreadable++;
  }
  // Newest first, so the first log seen of a film is its latest. A log with no date goes last.
  logs.sort((a, b) => (b.watchedOn ?? "").localeCompare(a.watchedOn ?? ""));

  const films = new Map<string, SourceFilm & { entries: FileEntry[] }>();
  const diary: ImportedDiaryEntry[] = [];
  for (const { log, watchedOn } of logs) {
    const title = log.title || `Film ${log.tmdbId}`;
    const year = log.year ?? null;
    const key = log.tmdbId ? `tmdb:${log.tmdbId}` : `${title.toLowerCase()}|${year ?? ""}`;
    if (watchedOn) diary.push({ title, year, watchedOn, rewatch: Boolean(log.rewatch), rating: log.rating ?? null });

    const entry = entryOf(log, watchedOn);
    const seen = films.get(key);
    if (seen) {
      seen.entries.push(entry);
      continue;
    }
    const known: MatchedFilm | undefined = log.tmdbId
      ? { tmdbId: log.tmdbId, title, ...(log.year && { year: log.year }), ...(log.poster && { poster: log.poster }) }
      : undefined;
    // The film's own rating and review are its latest log's. They are only counted, for the figures on the screen.
    films.set(key, { title, year, rating: log.rating ?? null, review: entry.text === "" ? null : entry.text, ...(known && { known }), entries: [entry] });
  }
  // Oldest first, like every other source.
  diary.reverse();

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
      `It has ${formatCount(logs.length)} logs of ${formatFilmCount(films.size)}. Every log comes back as it was.`,
    );
  }

  const warnings: string[] = [];
  if (unreadable > 0) {
    warnings.push(unreadable === 1 ? "1 log could not be read, so it was skipped." : `${formatCount(unreadable)} logs could not be read, so they were skipped.`);
  }

  return {
    kind: "halation",
    whole: { films: [...films.values()], diary, warnings, wanted: [], lists: [] },
    about,
    ...((wantToWatch.length > 0 || lists.length > 0) && { extras: { wantToWatch, lists } }),
  };
}
