import { z } from "zod";
import { DISPLAY_NAME_MAX_CHARS, PROFILE_ABOUT_MAX_CHARS } from "@/lib/config";
import { usernameSchema } from "./username";

// Who a person is on the site: a username, the name shown beside what they write, and one
// optional line about them. Plain functions only. The browser keeps it through lib/profile/store.ts,
// and the server through lib/profile/saved.ts.

/** Text as it is kept on one line: line breaks and runs of spaces become one space, none at either end. */
const oneLine = z.string().transform((text) => text.replace(/\s+/g, " ").trim());

/** What the welcome step and "Edit profile" send. The server checks with it too. */
export const profileDetailsSchema = z.object({
  username: usernameSchema,
  displayName: oneLine.pipe(
    z
      .string()
      .min(1, "Add a name.")
      .max(DISPLAY_NAME_MAX_CHARS, `Use ${DISPLAY_NAME_MAX_CHARS} characters or fewer for your name.`),
  ),
  /** Empty when the person wrote nothing. */
  about: oneLine.pipe(
    z.string().max(PROFILE_ABOUT_MAX_CHARS, `Keep the line about you to ${PROFILE_ABOUT_MAX_CHARS} characters or fewer.`),
  ),
});

export type ProfileDetails = z.infer<typeof profileDetailsSchema>;

/**
 * What GET, PUT and skip under /api/v1/me/profile answer with. `keptIn` says where profiles live:
 * - "account": in the database. `profile` is null until the person has a username.
 * - "browser": this copy of the site has no database, so the browser keeps the profile itself.
 */
export const profileAnswerSchema = z.discriminatedUnion("keptIn", [
  z.object({
    keptIn: z.literal("account"),
    // Only the shape is checked. A saved profile stays readable if a rule for new ones changes later.
    profile: z.object({ username: z.string(), displayName: z.string(), about: z.string() }).nullable(),
  }),
  z.object({ keptIn: z.literal("browser") }),
]);

export type ProfileAnswer = z.infer<typeof profileAnswerSchema>;

/**
 * Reads kept text back as a profile. Never throws: damaged text, or a profile that
 * breaks a rule, is read as no profile, and the person is asked to set one up again.
 */
export function parseProfileDetails(text: string): ProfileDetails | null {
  try {
    const checked = profileDetailsSchema.safeParse(JSON.parse(text));
    return checked.success ? checked.data : null;
  } catch {
    return null;
  }
}

/** The letter for a person's mark: the first character of their name, as a capital. */
export function initialOf(displayName: string): string {
  const [first = ""] = Array.from(displayName.trim());
  return first.toUpperCase();
}
