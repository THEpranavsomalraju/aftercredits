import { z } from "zod";
import { FAVOURITES_MAX } from "@/lib/config";
import { tmdbIdSchema } from "@/lib/logs/wire";
import { favouriteSchema } from "./model";

// What travels between the browser and the routes under /api/v1/me/favourites: the body a request may carry, and
// the answers. A favourite comes back as a Favourite (lib/favourites/model.ts), the shape the profile already draws.
//
// Whose favourites they are is in none of these. The server takes that from the sign-in and from nowhere else,
// and a body that names a person is refused.

/** What PUT /me/favourites carries: every favourite the person now has, in order, by TMDB's id. A film is named once. */
export const favouritesToKeepSchema = z.strictObject({
  films: z
    .array(tmdbIdSchema)
    .max(FAVOURITES_MAX)
    .refine((films) => new Set(films).size === films.length),
});
export type FavouritesToKeep = z.infer<typeof favouritesToKeepSchema>;

/** Why a film was left out: TMDB does not have it, or it could not be loaded just now, so sending it again may work. */
export const favouriteNotSavedReasonSchema = z.enum(["film-not-found", "film-unavailable"]);
export type FavouriteNotSavedReason = z.infer<typeof favouriteNotSavedReasonSchema>;

/**
 * What GET /me/favourites answers. "account" comes with who the server took the person to be and their
 * favourites in order. "browser" is a copy of the site with no database: the browser keeps them there.
 */
export const favouritesAnswerSchema = z.discriminatedUnion("keptIn", [
  z.object({ keptIn: z.literal("account"), person: z.uuid(), favourites: z.array(favouriteSchema) }),
  z.object({ keptIn: z.literal("browser") }),
]);
export type FavouritesAnswer = z.infer<typeof favouritesAnswerSchema>;

/** What PUT /me/favourites answers: the favourites as saved, in order, and each film that was left out with the reason. */
export const savedFavouritesAnswerSchema = z.object({
  favourites: z.array(favouriteSchema),
  notSaved: z.array(z.object({ tmdbId: tmdbIdSchema, reason: favouriteNotSavedReasonSchema })),
});
export type SavedFavouritesAnswer = z.infer<typeof savedFavouritesAnswerSchema>;

/** What GET /people/:username/favourites answers: that person's favourites, in their order. */
export const publicFavouritesAnswerSchema = z.object({ favourites: z.array(favouriteSchema) });
export type PublicFavouritesAnswer = z.infer<typeof publicFavouritesAnswerSchema>;
