import { z } from "zod";
import { PROFILE_PICTURE_MAX_BYTES, PROFILE_PICTURE_MAX_SIDE_PX, PROFILE_PICTURE_TYPES } from "@/lib/config";
import { formatCount } from "@/lib/format";

// A person's profile picture (#371): what travels between the browser and the routes, and the lines a person is
// told. Plain shapes only, so the browser and the server share them. The server's side is lib/profile/picture.ts
// (reading a file and making the kept picture) and lib/profile/picture-saved.ts (the database).

/** Where a person's own picture is read, saved and removed. */
export const MY_PICTURE_ROUTE = "/api/v1/me/profile/picture";

/** The name of the one field the form carries: the file. */
export const PICTURE_FIELD = "picture";

/**
 * The name of a picture as it is saved: sixteen characters from a hash of its bytes. It is part of a picture's
 * address, so the address changes whenever the picture does.
 */
export const pictureVersionSchema = z.string().regex(/^[0-9a-f]{16}$/);

/** The address of a person's own picture, for the person themselves. */
export function myPictureAddress(version: string): string {
  return `${MY_PICTURE_ROUTE}?v=${version}`;
}

/**
 * The address of a person's picture, for anyone who may be shown that person. Undefined for a person with no
 * picture, and for one with no username, who has no page. Whether the reader gets the picture is the route's to say.
 */
export function pictureAddress(username: string, version: string | null | undefined): string | undefined {
  if (!version || username === "") return undefined;
  return `/api/v1/people/${encodeURIComponent(username)}/picture?v=${version}`;
}

/** The line for a file that is not one of the three kinds, or is not a picture at all. The browser says it too. */
export const NOT_A_PICTURE = "That file isn’t a JPEG, PNG or WebP picture. Choose another.";

const megabytes = (bytes: number) => formatCount(Math.floor(bytes / (1024 * 1024)));

/** The line for a file with more bytes than `most`. */
export const pictureTooBig = (most: number) => `That picture is over ${megabytes(most)} MB. Choose a smaller one.`;

/** The line for a picture with more pixels along a side than the server reads. Only a request made by hand meets it. */
export const PICTURE_TOO_LARGE = `That picture is over ${formatCount(PROFILE_PICTURE_MAX_SIDE_PX)} pixels on a side. Choose a smaller one.`;

/** The line for a picture that was read and then could not be saved, or one the browser could not draw. */
export const PICTURE_NOT_SAVED = "Your picture didn’t save. Try again.";

/** The line for a picture that could not be removed. */
export const PICTURE_NOT_REMOVED = "Your picture wasn’t removed. Try again.";

/**
 * What PUT /me/profile/picture is sent: a form with one file in it and nothing else. What the file says about
 * itself (its name and type) is never read: the server looks at the bytes (lib/profile/picture.ts).
 */
export const pictureFormSchema = z.strictObject({
  [PICTURE_FIELD]: z
    .instanceof(Blob, { error: NOT_A_PICTURE })
    .refine((file) => file.size > 0, NOT_A_PICTURE)
    .refine((file) => file.size <= PROFILE_PICTURE_MAX_BYTES, pictureTooBig(PROFILE_PICTURE_MAX_BYTES)),
});

/** What PUT and DELETE /me/profile/picture answer: the picture the account now has. Null when it has none. */
export const pictureAnswerSchema = z.object({ picture: pictureVersionSchema.nullable() });
export type PictureAnswer = z.infer<typeof pictureAnswerSchema>;

/** True when a file says it is one of the kinds a picture may be chosen from. Only the browser asks: the server never believes it. */
export function saysItIsAPicture(type: string): boolean {
  return (PROFILE_PICTURE_TYPES as readonly string[]).includes(type);
}
