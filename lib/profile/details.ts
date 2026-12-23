import { z } from "zod";
import { DISPLAY_NAME_MAX_CHARS, PROFILE_ABOUT_MAX_CHARS } from "@/lib/config";
import { usernameSchema } from "./username";

// Who a person is on the site: a username, the name shown beside what they write, and one
// optional line about them. Plain functions only. Where it is kept is lib/profile/store.ts.

/** Text as it is kept on one line: line breaks and runs of spaces become one space, none at either end. */
const oneLine = z.string().transform((text) => text.replace(/\s+/g, " ").trim());

/** What the welcome step and "Edit profile" send. The server will reuse this when profiles are saved (#58). */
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
