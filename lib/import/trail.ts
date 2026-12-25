import { z } from "zod";
import {
  IMPORT_ASIDE_ENTRIES_MAX,
  IMPORT_ASIDE_MAX,
  IMPORT_TITLE_MAX_CHARS,
  IMPORT_UNDO_MAX,
  LIST_NOTE_MAX_CHARS,
  LISTS_MAX,
  LOG_STORED_TEXT_MAX_CHARS,
} from "@/lib/config";
import { listIdSchema } from "@/lib/lists/model";
import { logToAddSchema, myLogSchema, type MyLog } from "@/lib/logs/mine";
import { isValidRating } from "@/lib/reviews";

// What an import leaves behind besides its films: the films it could not find, set
// aside to be found later, and a note of what it added, so it can be undone exactly.

const importIdSchema = z.string().min(1).max(64);

/** One viewing of a film that is set aside: everything a log says, except which film it is about. */
const entrySchema = logToAddSchema.omit({ film: true });

/** A film from an export that was not found, and everything that should happen once it is. */
export const asideFilmSchema = z.object({
  /** Tells the films set aside apart: the export's title and year (see filmKey). */
  id: z.string().min(1).max(IMPORT_TITLE_MAX_CHARS + 8),
  importId: importIdSchema,
  /** The title and year as the export has them. */
  title: z.string().min(1).max(IMPORT_TITLE_MAX_CHARS),
  year: z.number().int().nullable(),
  /** True when the person logged it, so once found it goes into their log with what they said about it. */
  logged: z.boolean(),
  /** Every viewing of it the file had, newest first, each as the log it will become. */
  entries: z.array(entrySchema).max(IMPORT_ASIDE_ENTRIES_MAX).optional(),
  /**
   * A film set aside before every viewing was kept has these three and no entries. They are
   * read as one log (see entriesOfAside).
   */
  rating: z.number().refine(isValidRating).optional(),
  review: z.object({ text: z.string().min(1).max(LOG_STORED_TEXT_MAX_CHARS) }).optional(),
  watchedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** True when it was saved for later, so once found it goes into Want to watch. */
  wanted: z.boolean(),
  /** The brought-over lists it belongs in, with its place counting from 0 and the note beside it. */
  lists: z
    .array(z.object({ listId: listIdSchema, position: z.number().int().min(0), note: z.string().max(LIST_NOTE_MAX_CHARS) }))
    .max(LISTS_MAX),
});

export type AsideFilm = z.infer<typeof asideFilmSchema>;

/** The logs a film that was set aside becomes once it is found. None when the person did not log it. */
export function entriesOfAside(film: AsideFilm): z.infer<typeof entrySchema>[] {
  if (!film.logged) return [];
  if (film.entries) return film.entries;
  return [
    {
      ...(film.rating !== undefined && { rating: film.rating }),
      ...(film.watchedOn && { watchedOn: film.watchedOn }),
      text: film.review?.text ?? "",
      ...(film.review && { unpublished: true as const }),
    },
  ];
}

/** Logs as a record keeps them. An entry that is not a log is dropped on its own. */
const logsSchema = z.array(z.unknown()).transform((entries): MyLog[] =>
  entries.flatMap((entry) => {
    const log = myLogSchema.safeParse(entry);
    return log.success ? [log.data] : [];
  }),
);

/**
 * What one import added outside its own films. Undo takes back exactly this. The browser that ran the import keeps
 * it in its trail, and where the account keeps the log, the account keeps it too (`imports.record`, #358), so any
 * browser the person signs in on can undo the import whole. It can hold what the person wrote on a log.
 */
export const importRecordSchema = z.object({
  importId: importIdSchema,
  /** The moment of the import. Everything it added carries this same moment. */
  at: z.iso.datetime(),
  /** The films it put into Want to watch, by film id. */
  savedFilmIds: z.array(z.string().min(1).max(64)),
  lists: z.array(
    z.object({
      /** The list it made. */
      listId: listIdSchema,
      /** What tells the exported list apart, so the same list is not brought in twice. */
      source: z.string().max(400),
      /** The films it put in the list, by film id. */
      filmIds: z.array(z.string().min(1).max(64)),
    }),
  ),
  /**
   * The logs it gave a watch date to, as they were before. An entry that is not a log is dropped
   * on its own, so a record from before logs were kept this way still reads.
   */
  before: logsSchema,
  /**
   * Those same logs as the import left them. Undo puts a log back only while it still says this: one that was
   * changed since is the person's (filledByImport in lib/logs/mine.ts). Missing on a record made before this was noted.
   */
  filled: logsSchema.optional(),
  /**
   * True when this record was worked out from the account, in a browser that did not run the import, for an
   * import the account itself has no record of (recordFromAccount in lib/import/whole.ts). Such a record holds only what carries the import's own moment.
   * It cannot know what the import put back from our own download or which logs it filled in, and undo says so.
   */
  elsewhere: z.literal(true).optional(),
  /**
   * What it put back from our own download (see lib/import/sources/restore.ts). Unlike the films above,
   * these keep the moments the download gave them, so they are noted one by one.
   */
  restored: z
    .object({
      /** The films it put back into Want to watch, each with the moment it was first saved. */
      saved: z.array(z.object({ filmId: z.string().min(1).max(64), savedAt: z.iso.datetime() })),
      /** The lists it put back whole (`made`), and the films it put into lists that were already there. */
      lists: z.array(z.object({ listId: listIdSchema, made: z.boolean(), filmIds: z.array(z.string().min(1).max(64)) })),
    })
    .optional(),
});

export type ImportRecord = z.infer<typeof importRecordSchema>;

export type ImportTrail = {
  /** The films set aside, oldest first. */
  aside: AsideFilm[];
  /** One record per import that can still be undone, oldest first. */
  imports: ImportRecord[];
};

/**
 * Reads the trail as the browser kept it. Never throws: text that is not a trail gives
 * an empty one, and an entry that is not what it should be is dropped on its own.
 */
export function parseTrail(text: string | null): ImportTrail {
  let stored: unknown;
  try {
    stored = JSON.parse(text ?? "null");
  } catch {
    stored = null;
  }
  const shape = z.object({ aside: z.array(z.unknown()), imports: z.array(z.unknown()) }).safeParse(stored);
  if (!shape.success) return { aside: [], imports: [] };

  const aside: AsideFilm[] = [];
  for (const entry of shape.data.aside) {
    const film = asideFilmSchema.safeParse(entry);
    if (film.success && !aside.some((one) => one.id === film.data.id)) aside.push(film.data);
  }
  const imports: ImportRecord[] = [];
  for (const entry of shape.data.imports) {
    const record = importRecordSchema.safeParse(entry);
    if (record.success && !imports.some((one) => one.importId === record.data.importId)) imports.push(record.data);
  }
  return { aside: aside.slice(0, IMPORT_ASIDE_MAX), imports: imports.slice(-IMPORT_UNDO_MAX) };
}
