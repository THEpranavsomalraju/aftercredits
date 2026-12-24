import { z } from "zod";
import { LOGGED_AT_EARLIEST, RATING_MAX, RATING_MIN, RECORD_BATCH_MAX } from "@/lib/config";
import { tmdbIdSchema } from "@/lib/logs/wire";
import { isValidRating } from "@/lib/reviews";
import { entrySchema } from "./model";

// What travels between the browser and the routes under /api/v1/me/record: the body a request may carry, and the
// answers. An entry comes back as an Entry (lib/calls/model.ts), the shape every screen already draws.
//
// Whose record it is is in none of these. The server takes that from the sign-in and from nowhere else, and a
// body that names a person is refused. NOBODY BUT ITS OWNER EVER READS A RECORD: no route answers another person's.

const ratingSchema = z.number().refine(isValidRating);

/**
 * A moment from the browser: when a call was made, or when a rating answered it. Not before LOGGED_AT_EARLIEST,
 * which keeps out years the database cannot hold. The server never keeps a moment later than its own clock.
 */
const momentSchema = z.iso.datetime().refine((moment) => Date.parse(moment) >= Date.parse(LOGGED_AT_EARLIEST));

/** One entry to keep, its film named by TMDB's id. It is a call, or a guess with the rating that answered it. */
const entryToKeepSchema = z
  .strictObject({
    tmdbId: tmdbIdSchema,
    /** The person's own call. */
    mine: ratingSchema.optional(),
    /** The site's guess as it stood. Kept only when the entry is new: a kept guess is never changed. */
    site: z
      .strictObject({
        value: z.number().min(RATING_MIN).max(RATING_MAX),
        usual: z.number().min(RATING_MIN).max(RATING_MAX),
        from: z.enum(["everyone", "tmdb"]),
      })
      .optional(),
    madeAt: momentSchema.optional(),
    /** The rating that answered it. Kept only while the entry has none: a settled entry never changes again. */
    settled: z.strictObject({ gave: ratingSchema, at: momentSchema }).optional(),
  })
  .refine((entry) => entry.mine !== undefined || (entry.site !== undefined && entry.settled !== undefined));
export type EntryToKeep = z.infer<typeof entryToKeepSchema>;

/**
 * What POST /me/record/batch carries: entries to keep and films whose entry to take off, at most
 * RECORD_BATCH_MAX together. A film may be named once: not twice in either list, and not in both.
 */
export const recordBatchSchema = z
  .strictObject({
    keep: z.array(entryToKeepSchema).default([]),
    remove: z.array(tmdbIdSchema).default([]),
  })
  .refine(({ keep, remove }) => keep.length + remove.length <= RECORD_BATCH_MAX)
  .refine(({ keep, remove }) => {
    const named = [...keep.map((entry) => entry.tmdbId), ...remove];
    return new Set(named).size === named.length;
  });
export type RecordBatch = z.infer<typeof recordBatchSchema>;

/**
 * Why an entry was left out. "full" is a record at RECORD_MAX. "film-not-found" is a film TMDB does not have,
 * "film-unavailable" one that could not be loaded just now. "not-found" is a film to take off that had no entry.
 */
export const recordNotSavedReasonSchema = z.enum(["full", "film-not-found", "film-unavailable", "not-found"]);
export type RecordNotSavedReason = z.infer<typeof recordNotSavedReasonSchema>;

/**
 * What GET /me/record answers. "account" comes with who the server took the person to be and every entry of
 * their record, newest made first. "browser" is a copy of the site with no database: the browser keeps it there.
 */
export const recordAnswerSchema = z.discriminatedUnion("keptIn", [
  z.object({ keptIn: z.literal("account"), person: z.uuid(), entries: z.array(entrySchema) }),
  z.object({ keptIn: z.literal("browser") }),
]);
export type RecordAnswer = z.infer<typeof recordAnswerSchema>;

/** What POST /me/record/batch answers: each kept entry as the database holds it now, the films taken off, and what was left out. */
export const recordBatchAnswerSchema = z.object({
  entries: z.array(entrySchema),
  removed: z.array(tmdbIdSchema),
  notSaved: z.array(z.object({ tmdbId: tmdbIdSchema, reason: recordNotSavedReasonSchema })),
});
export type RecordBatchAnswer = z.infer<typeof recordBatchAnswerSchema>;
