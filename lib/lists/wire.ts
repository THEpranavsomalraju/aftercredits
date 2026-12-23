import { z } from "zod";
import {
  LIST_DESCRIPTION_MAX_CHARS,
  LIST_FILMS_MAX,
  LIST_NAME_MAX_CHARS,
  LIST_NOTE_MAX_CHARS,
  LOGGED_AT_EARLIEST,
  USERNAME_MAX_CHARS,
} from "@/lib/config";
import { tmdbIdSchema } from "@/lib/logs/wire";
import { usernameSchema } from "@/lib/profile/username";
import { listEntrySchema, tidyName, tidyText } from "./model";

// What travels between the browser and the routes under /api/v1/me/lists: the bodies a request may carry, and
// the answers. The routes check with these, and the browser can check with the same ones before it sends anything.
//
// Whose list it is is in none of these. The server takes that from the sign-in and from nowhere else, and a body
// that names a person is refused.

/**
 * A list as an account keeps it: FilmList in lib/lists/model.ts, with `onlyMe`. Its id is a uuid, because the
 * database keeps it as one. Each film is filled from the film's row.
 */
export const accountListSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(LIST_NAME_MAX_CHARS),
  description: z.string().max(LIST_DESCRIPTION_MAX_CHARS),
  ranked: z.boolean(),
  /** True while only its owner can read the list, its films and their notes. */
  onlyMe: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  entries: z.array(listEntrySchema),
});
export type AccountList = z.infer<typeof accountListSchema>;

/** A list's id, as the database writes it: lower case. */
const listIdSchema = z.uuid().transform((id) => id.toLowerCase());

/** The list in the address of /me/lists/:id. */
export const listAddressSchema = z.object({ id: listIdSchema });

/** Where GET /me/lists carries on from: the id of the last list of the page before. */
export const listsPageSchema = z.object({ after: listIdSchema.optional() });

/**
 * A moment something was made somewhere else first: in a browser, or in a file. Not before LOGGED_AT_EARLIEST,
 * which keeps out years the database cannot hold. The server never keeps a moment later than its own clock.
 */
const earlierMomentSchema = z.iso.datetime().refine((moment) => Date.parse(moment) >= Date.parse(LOGGED_AT_EARLIEST));

/** A list's name as it is kept (tidyName). One with no words is refused. */
const nameSchema = z
  .string()
  .transform(tidyName)
  .refine((name) => name !== "", { error: "Give the list a name." });

/** A description as it is kept: trimmed, and cut to the longest allowed. */
const descriptionSchema = z.string().transform((text) => tidyText(text, LIST_DESCRIPTION_MAX_CHARS));

/** What POST /me/lists carries. The browser chooses the id, so sending the same list twice makes it once. */
export const newListSchema = z.strictObject({
  id: listIdSchema,
  name: nameSchema,
  description: descriptionSchema.default(""),
  ranked: z.boolean().default(false),
  createdAt: earlierMomentSchema.optional(),
});
export type NewAccountList = z.infer<typeof newListSchema>;

/**
 * What PATCH /me/lists/:id carries: any of these, and at least one. `onlyMe: false` lets other people read the
 * list, its films and their notes, and `onlyMe: true` takes that back at once.
 */
export const changeListSchema = z
  .strictObject({
    name: nameSchema.optional(),
    description: descriptionSchema.optional(),
    ranked: z.boolean().optional(),
    onlyMe: z.boolean().optional(),
  })
  .refine((change) => Object.values(change).some((value) => value !== undefined));
export type ListChange = z.infer<typeof changeListSchema>;

/** One film of a list, as PUT /me/lists/:id/films carries it. */
const listFilmSchema = z.strictObject({
  tmdbId: tmdbIdSchema,
  note: z
    .string()
    .default("")
    .transform((text) => tidyText(text, LIST_NOTE_MAX_CHARS)),
  /** For a film that was added somewhere else first. A film already in the list keeps the moment it has. */
  addedAt: earlierMomentSchema.optional(),
});

/** What PUT /me/lists/:id/films carries: every film the list now holds, in order. A film is named once. */
export const listFilmsSchema = z.strictObject({
  films: z
    .array(listFilmSchema)
    .max(LIST_FILMS_MAX)
    .refine((films) => new Set(films.map((film) => film.tmdbId)).size === films.length),
});
export type ListFilms = z.infer<typeof listFilmsSchema>;

/** Why a film was left out of a list: TMDB does not have it, or it could not be loaded just now, so sending it again may work. */
export const listFilmNotSavedReasonSchema = z.enum(["film-not-found", "film-unavailable"]);
export type ListFilmNotSavedReason = z.infer<typeof listFilmNotSavedReasonSchema>;

/**
 * What GET /me/lists answers. "account" comes with who the server took the person to be, one page of their lists
 * in order of id, and `next`: the id to ask for the page after, or null when this was the last.
 * "browser" is a copy of the site with no database: the browser keeps the lists there.
 */
export const listsAnswerSchema = z.discriminatedUnion("keptIn", [
  z.object({ keptIn: z.literal("account"), person: z.uuid(), lists: z.array(accountListSchema), next: z.uuid().nullable() }),
  z.object({ keptIn: z.literal("browser") }),
]);
export type ListsAnswer = z.infer<typeof listsAnswerSchema>;

/** What POST and PATCH answer: the list as the database saved it. */
export const listAnswerSchema = z.object({ list: accountListSchema });
export type ListAnswer = z.infer<typeof listAnswerSchema>;

/** What DELETE /me/lists/:id answers: the id of the list that was deleted. */
export const removedListAnswerSchema = z.object({ removed: z.uuid() });
export type RemovedListAnswer = z.infer<typeof removedListAnswerSchema>;

/** What PUT /me/lists/:id/films answers: the list as saved, and each film that was left out with the reason. */
export const listFilmsAnswerSchema = z.object({
  list: accountListSchema,
  notSaved: z.array(z.object({ tmdbId: tmdbIdSchema, reason: listFilmNotSavedReasonSchema })),
});
export type ListFilmsAnswer = z.infer<typeof listFilmsAnswerSchema>;

/**
 * A list as a reader who may not be its owner is given it: the list, its films and their notes, and who made it,
 * by username. Never an account id. `yours` is true when the reader made it.
 */
export const publicListSchema = accountListSchema.omit({ onlyMe: true }).extend({
  /** Who made the list. Null only for the reader's own list, when they have not chosen a username yet. */
  by: z.object({ username: z.string().min(1).max(USERNAME_MAX_CHARS), displayName: z.string() }).nullable(),
  yours: z.boolean(),
});
export type PublicList = z.infer<typeof publicListSchema>;

/** The person in the address of GET /people/:username/lists. Text that could never be a username is answered as a username nobody has. */
export const personAddressSchema = z.object({ username: usernameSchema });

/** What GET /lists/:id answers. */
export const publicListAnswerSchema = z.object({ list: publicListSchema });
export type PublicListAnswer = z.infer<typeof publicListAnswerSchema>;

/** What GET /people/:username/lists answers: one page of the lists that person shows, and the id to ask for the page after, or null. */
export const publicListsAnswerSchema = z.object({ lists: z.array(publicListSchema), next: z.uuid().nullable() });
export type PublicListsAnswer = z.infer<typeof publicListsAnswerSchema>;
