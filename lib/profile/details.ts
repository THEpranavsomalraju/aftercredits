import { z } from "zod";
import { DISPLAY_NAME_MAX_CHARS, PROFILE_ABOUT_MAX_CHARS, PROFILE_PRONOUNS_MAX_CHARS } from "@/lib/config";
import { profileLinkSchema } from "./link";
import { usernameSchema } from "./username";

// Who a person is on the site: a username, the name shown beside what they write, and one
// optional line about them. Three more things are theirs to add or leave out: a link to their
// writing, their pronouns, and whether their counts show.
// Plain functions only. Where it is kept is lib/profile/store.ts.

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
  // The three below may be left out altogether: the welcome step does not ask for them,
  // and a profile kept before they existed does not have them.
  /** A link to the person's writing, as a full https address. Empty when they gave none. See lib/profile/link.ts. */
  link: profileLinkSchema.default(""),
  /** The person's pronouns, in their own words. Empty when they gave none. */
  pronouns: oneLine
    .pipe(z.string().max(PROFILE_PRONOUNS_MAX_CHARS, `Keep your pronouns to ${PROFILE_PRONOUNS_MAX_CHARS} characters or fewer.`))
    .default(""),
  /** False when the person has chosen to hide how many films they have logged and how many people they follow. */
  showCounts: z.boolean().default(true),
});

/** What the forms send: the three extras may be missing. */
export type TypedProfileDetails = z.input<typeof profileDetailsSchema>;

export type ProfileDetails = z.infer<typeof profileDetailsSchema>;

/** A kept profile. A kept link that fails the check is dropped on its own, and the rest of the profile stays. */
const keptProfileSchema = profileDetailsSchema.extend({ link: profileLinkSchema.default("").catch("") });

/**
 * Reads kept text back as a profile. Never throws: damaged text, or a profile that
 * breaks a rule, is read as no profile, and the person is asked to set one up again.
 * The one exception is the link: a kept link that is refused is read as no link.
 */
export function parseProfileDetails(text: string): ProfileDetails | null {
  try {
    const checked = keptProfileSchema.safeParse(JSON.parse(text));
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
