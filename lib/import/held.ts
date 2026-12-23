import { z } from "zod";
import { IMPORT_HELD_MAX_AGE_MS, IMPORT_HELD_MAX_BYTES, IMPORT_MAX_ROWS_PER_FILE, LISTS_MAX } from "@/lib/config";
import { parseLists } from "@/lib/lists/model";
import { isValidRating } from "@/lib/reviews";
import { parseSaved } from "@/lib/saved/model";
import { logToAddSchema } from "@/lib/logs/mine";
import { IMDB_ID } from "./sources/imdb";
import type { ChosenFile } from "./sources/types";

// Holding a file that was read before sign-in, so the person does not choose it again after.
// The public screen (/try) reads the file and holds what was read. The import screen takes it
// back once the person is signed in. Everything here is a plain function: where the text is
// kept is lib/import/held-store.ts.
//
// What is held is the file as read (a ChosenFile), not its bytes: it is smaller, and it is
// the very thing the import screen starts from. It has sat in the browser, where anything
// can change it, so it is checked again in full when it is read back and never trusted.

/** Raise this when the held shape changes in a way an older copy cannot be read as. An older copy is then thrown away. */
const HELD_VERSION = 2;

const text = z.string();
const year = z.number().int().nullable();
const rating = z.number().refine(isValidRating).nullable();
const namedFilm = z.object({ title: text.min(1), year });
const rows = <Item extends z.ZodType>(item: Item) => z.array(item).max(IMPORT_MAX_ROWS_PER_FILE);

/** The TMDB film a film already is, from our own download. */
const knownFilm = z.object({
  tmdbId: z.number().int().positive(),
  title: text,
  poster: text.optional(),
  year: z.number().int().optional(),
});

const sourceFilm = namedFilm.extend({
  rating,
  review: text.nullable(),
  imdbId: text.regex(IMDB_ID).optional(),
  undatedReview: text.nullable().optional(),
  known: knownFilm.optional(),
  // Our own download's logs, each checked the way a stored log is.
  entries: rows(logToAddSchema.omit({ film: true })).optional(),
});

const diaryEntry = namedFilm.extend({
  watchedOn: text.regex(/^\d{4}-\d{2}-\d{2}$/),
  rewatch: z.boolean(),
  rating,
  review: text.nullable().optional(),
  tags: z.array(text).optional(),
});

const importedList = z.object({
  name: text,
  description: text,
  url: text,
  films: rows(namedFilm.extend({ note: text })),
});

/**
 * A file as read. No text has its own length limit here, because the readers set none and the
 * size limit on the whole covers them all. Each part is checked again where it is used:
 * matching checks every title on the server.
 */
const chosenFileSchema = z.object({
  kind: z.enum(["letterboxd", "halation", "imdb", "csv"]),
  whole: z.object({
    films: rows(sourceFilm),
    diary: rows(diaryEntry),
    warnings: rows(text),
    wanted: rows(namedFilm),
    lists: z.array(importedList).max(LISTS_MAX),
  }),
  about: rows(text),
  // The same checks the browser's own stores run on what they kept: lib/saved/model.ts and lib/lists/model.ts.
  extras: z
    .object({
      wantToWatch: z.array(z.unknown()).transform((kept) => parseSaved(JSON.stringify(kept))),
      lists: z.array(z.unknown()).transform((kept) => parseLists(JSON.stringify(kept))),
    })
    .optional(),
});

const heldSchema = z.object({
  version: z.literal(HELD_VERSION),
  /** When it was held, in milliseconds since 1970. */
  heldAt: z.number().int().nonnegative(),
  file: chosenFileSchema,
});

/** True when text of this many bytes is too big to hold. */
export function isTooBigToHold(bytes: number): boolean {
  return bytes > IMPORT_HELD_MAX_BYTES;
}

/**
 * True when something held at `heldAt` should no longer be used at `now`: it is older than
 * the limit, or it claims to be from the future, which no honest copy does.
 */
export function isHeldExpired(heldAt: number, now: number): boolean {
  return now - heldAt > IMPORT_HELD_MAX_AGE_MS || heldAt > now;
}

/** What came of getting a file ready to hold: the text to keep, or why it cannot be held. */
export type HeldText = { ok: true; text: string } | { ok: false; reason: "too-big" | "unreadable" };

/**
 * A read file as the text to hold, stamped with the time `now`. It is refused when the text is
 * over the size limit, and when it would not read back as the same kind of file, so the screen
 * never promises a hand-over that will not happen.
 */
export function heldText(file: ChosenFile, now: number): HeldText {
  const written = JSON.stringify({ version: HELD_VERSION, heldAt: now, file });
  if (isTooBigToHold(new TextEncoder().encode(written).byteLength)) return { ok: false, reason: "too-big" };
  if (readHeld(written, now) === null) return { ok: false, reason: "unreadable" };
  return { ok: true, text: written };
}

/**
 * Reads held text back into a file, or gives null when it should not be used: there is none,
 * it is too big, it is not what we wrote, any part of it fails its check, or it is too old at `now`.
 * Never throws.
 */
export function readHeld(written: unknown, now: number): ChosenFile | null {
  if (typeof written !== "string" || isTooBigToHold(new TextEncoder().encode(written).byteLength)) return null;
  let data: unknown;
  try {
    data = JSON.parse(written);
  } catch {
    return null;
  }
  const held = heldSchema.safeParse(data);
  if (!held.success || isHeldExpired(held.data.heldAt, now)) return null;

  const { extras, ...file } = held.data.file;
  // Extras with nothing left after their checks are left out, the way the reader of our download leaves them out.
  return extras && extras.wantToWatch.length + extras.lists.length > 0 ? { ...file, extras } : file;
}
