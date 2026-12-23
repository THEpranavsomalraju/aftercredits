import { z } from "zod";
import { LOGGED_AT_EARLIEST, SAVED_BATCH_MAX } from "@/lib/config";
import { tmdbIdSchema } from "@/lib/logs/wire";
import { savedFilmSchema } from "./model";

// What travels between the browser and the routes under /api/v1/me/saved: the bodies a request may carry, and the
// answers. The routes check with these, and the browser can check with the same ones before it sends anything.
//
// A saved film comes back as a SavedFilm (lib/saved/model.ts), the shape every screen already draws.
//
// Whose list it is is in none of these. The server takes that from the sign-in and from nowhere else, and a body
// that names a person is refused.

/**
 * When a film was saved, for one that was saved somewhere else first: in a browser, or in a file. Not before
 * LOGGED_AT_EARLIEST, which keeps out years the database cannot hold. The server never keeps a moment later than
 * its own clock: a later one is kept as that clock, because a browser's clock that runs fast is not an error.
 */
const savedAtSchema = z.iso.datetime().refine((moment) => Date.parse(moment) >= Date.parse(LOGGED_AT_EARLIEST));

/** The film in the address of PUT and DELETE /me/saved/:tmdbId: TMDB's id, as digits and nothing else. */
export const savedFilmAddressSchema = z.object({
  tmdbId: z
    .string()
    .regex(/^[1-9]\d{0,8}$/)
    .transform(Number)
    .pipe(tmdbIdSchema),
});

/** What PUT /me/saved/:tmdbId may carry. The film is in the address. */
export const saveFilmSchema = z.strictObject({ savedAt: savedAtSchema.optional() });
export type SaveFilm = z.infer<typeof saveFilmSchema>;

/** One film a batch adds. */
const batchAddSchema = z.strictObject({ tmdbId: tmdbIdSchema, savedAt: savedAtSchema.optional() });

/**
 * What POST /me/saved/batch carries: films to add and films to take off, at most SAVED_BATCH_MAX together.
 * A film may be named once: not twice in either list, and not in both.
 */
export const savedBatchSchema = z
  .strictObject({
    add: z.array(batchAddSchema).default([]),
    remove: z.array(tmdbIdSchema).default([]),
  })
  .refine(({ add, remove }) => add.length + remove.length <= SAVED_BATCH_MAX)
  .refine(({ add, remove }) => {
    const named = [...add.map((film) => film.tmdbId), ...remove];
    return new Set(named).size === named.length;
  });
export type SavedBatch = z.infer<typeof savedBatchSchema>;

/**
 * Why a batch did not save one film. "full" is a list at SAVED_FILMS_MAX. "film-not-found" is a film TMDB does not
 * have, and "film-unavailable" is one that could not be loaded just now, so sending it again may work.
 * "not-found" is a film to take off that was not on the list.
 */
export const notSavedReasonSchema = z.enum(["full", "film-not-found", "film-unavailable", "not-found"]);
export type NotSavedReason = z.infer<typeof notSavedReasonSchema>;

/**
 * What GET /me/saved answers. "account" comes with who the server took the person to be and everything they
 * saved, newest saved first. "browser" is a copy of the site with no database: the browser keeps the list there.
 */
export const savedAnswerSchema = z.discriminatedUnion("keptIn", [
  z.object({ keptIn: z.literal("account"), person: z.uuid(), films: z.array(savedFilmSchema) }),
  z.object({ keptIn: z.literal("browser") }),
]);
export type SavedAnswer = z.infer<typeof savedAnswerSchema>;

/** What PUT /me/saved/:tmdbId answers: the film as the database saved it. */
export const savedFilmAnswerSchema = z.object({ film: savedFilmSchema });
export type SavedFilmAnswer = z.infer<typeof savedFilmAnswerSchema>;

/** What DELETE /me/saved/:tmdbId answers: TMDB's id of the film that was taken off. */
export const removedSavedAnswerSchema = z.object({ removed: tmdbIdSchema });
export type RemovedSavedAnswer = z.infer<typeof removedSavedAnswerSchema>;

/** What POST /me/saved/batch answers: the films as saved, the films taken off, and each film it could not do with the reason. */
export const savedBatchAnswerSchema = z.object({
  saved: z.array(savedFilmSchema),
  removed: z.array(tmdbIdSchema),
  notSaved: z.array(z.object({ tmdbId: tmdbIdSchema, reason: notSavedReasonSchema })),
});
export type SavedBatchAnswer = z.infer<typeof savedBatchAnswerSchema>;
