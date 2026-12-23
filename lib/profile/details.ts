import { z } from "zod";
import { DISPLAY_NAME_MAX_CHARS, PROFILE_ABOUT_MAX_CHARS, PROFILE_LINK_MAX_CHARS, PRONOUNS_MAX_CHARS } from "@/lib/config";
import { LINK_REASON, readLink } from "./link";
import { usernameSchema } from "./username";

// Who a person is on the site: a username, the name shown beside what they write, and what they
// choose to add: a line about them, pronouns, a link, and whether their counts show.
// Plain functions only. Where it is kept is lib/profile/store.ts.

/** Text as it is kept on one line: line breaks and runs of spaces become one space, none at either end. */
const oneLine = z.string().transform((text) => text.replace(/\s+/g, " ").trim());

/** Empty, or an https address. See readLink for what is refused. */
const linkSchema = z
  .string()
  .transform((typed, context) => {
    if (typed.trim() === "") return "";
    const link = readLink(typed);
    if (link !== null) return link;
    context.addIssue({ code: "custom", message: LINK_REASON });
    return z.NEVER;
  })
  .pipe(z.string().max(PROFILE_LINK_MAX_CHARS, `Keep the link to ${PROFILE_LINK_MAX_CHARS} characters or fewer.`));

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
  // The welcome step does not ask for these, and profiles kept before they existed do not have them, so each has a default.
  pronouns: oneLine
    .pipe(z.string().max(PRONOUNS_MAX_CHARS, `Keep pronouns to ${PRONOUNS_MAX_CHARS} characters or fewer.`))
    .default(""),
  link: linkSchema.default(""),
  /** False hides how many films they logged and how many people they follow. */
  showCounts: z.boolean().default(true),
});

export type ProfileDetails = z.infer<typeof profileDetailsSchema>;

/** What a form sends, before it is checked. The fields with a default can be left out. */
export type TypedProfileDetails = z.input<typeof profileDetailsSchema>;

/** Why a typed link is refused, or null when it is fine. An empty one is fine. */
export function linkProblem(typed: string): string | null {
  const checked = linkSchema.safeParse(typed);
  return checked.success ? null : checked.error.issues[0].message;
}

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
