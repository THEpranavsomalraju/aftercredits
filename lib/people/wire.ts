import { z } from "zod";
import { USERNAME_MAX_CHARS } from "@/lib/config";
import { usernameSchema } from "@/lib/profile/username";

// What travels between the browser and the follow routes: GET /api/v1/me/following, and PUT and DELETE
// /api/v1/people/:username/follow. The routes check with these, and the browser reads the answers with them.
//
// A person is named by username, the only name for a person a browser knows. No account id of anyone but the
// asker is in any of these. Who follows is in none of them: the server takes that from the sign-in.

/**
 * The person in the address of the follow routes. Capitals are tidied, as when a username is chosen. Text that
 * could never be a username is refused here, and the route answers it exactly as a username nobody has.
 */
export const followAddressSchema = z.object({ username: usernameSchema });

/** A person someone follows, as a screen shows them. */
export const followedSchema = z.object({
  username: z.string().min(1).max(USERNAME_MAX_CHARS),
  displayName: z.string(),
  /** When the follow was made, as a full date and time: "2026-12-22T19:30:00.000Z". */
  since: z.iso.datetime(),
});

/**
 * What GET /me/following answers. "account" comes with who the server took the person to be and everyone they
 * follow, newest follow first. "browser" is a copy of the site with no database, where a follow is kept only in
 * the page and is gone on reload.
 */
export const followingAnswerSchema = z.discriminatedUnion("keptIn", [
  z.object({ keptIn: z.literal("account"), person: z.uuid(), following: z.array(followedSchema) }),
  z.object({ keptIn: z.literal("browser") }),
]);
export type FollowingAnswer = z.infer<typeof followingAnswerSchema>;

/** What PUT /people/:username/follow answers: the follow as the database saved it. */
export const followedAnswerSchema = z.object({ followed: followedSchema });
export type FollowedAnswer = z.infer<typeof followedAnswerSchema>;

/** What DELETE /people/:username/follow answers: the username of the person no longer followed. */
export const unfollowedAnswerSchema = z.object({ unfollowed: z.string() });
export type UnfollowedAnswer = z.infer<typeof unfollowedAnswerSchema>;
