import { z } from "zod";
import { IMPORT_ASIDE_MAX, IMPORT_TITLE_MAX_CHARS, IMPORT_UNDO_MAX, LIST_NOTE_MAX_CHARS, LISTS_MAX } from "@/lib/config";
import { listIdSchema } from "@/lib/lists/model";
import { isValidRating } from "@/lib/reviews";
import { importedReviewSchema, keptFilmSchema } from "./model";

// What an import leaves behind besides its films: the films it could not find, set
// aside to be found later, and a note of what it added, so it can be undone exactly.

const importIdSchema = z.string().min(1).max(64);

/** A film from an export that was not found, and everything that should happen once it is. */
export const asideFilmSchema = z.object({
  /** Tells the films set aside apart: the export's title and year (see filmKey). */
  id: z.string().min(1).max(IMPORT_TITLE_MAX_CHARS + 8),
  importId: importIdSchema,
  /** The title and year as the export has them. */
  title: z.string().min(1).max(IMPORT_TITLE_MAX_CHARS),
  year: z.number().int().nullable(),
  /** True when the person logged it, so once found it is kept with what they said about it. */
  logged: z.boolean(),
  rating: z.number().refine(isValidRating).optional(),
  review: importedReviewSchema.optional(),
  watchedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** True when it was saved for later, so once found it goes into Want to watch. */
  wanted: z.boolean(),
  /** The brought-over lists it belongs in, with its place counting from 0 and the note beside it. */
  lists: z
    .array(z.object({ listId: listIdSchema, position: z.number().int().min(0), note: z.string().max(LIST_NOTE_MAX_CHARS) }))
    .max(LISTS_MAX),
});

export type AsideFilm = z.infer<typeof asideFilmSchema>;

/** What one import added outside its own films. Undo takes back exactly this. */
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
  /** The kept films it updated, as they were before. */
  before: z.array(keptFilmSchema),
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
