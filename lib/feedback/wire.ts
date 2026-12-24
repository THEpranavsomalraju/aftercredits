import { z } from "zod";
import { FEEDBACK_MAX_CHARS, FEEDBACK_PAGE_MAX_CHARS } from "@/lib/config";
import { formatCount } from "@/lib/format";

// What POST /api/v1/feedback takes and answers: one message from "Report a problem". Nothing here is server-only.

/** What a message can be about. The names are the ones the feedback table keeps in `kind`. */
export const FEEDBACK_KINDS = ["broken", "change"] as const;

export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** Each kind as the window offers it. */
export const FEEDBACK_KIND_LABELS: Record<FeedbackKind, string> = {
  broken: "Something is broken",
  change: "Something I’d change",
};

export const MESSAGE_NEEDED = "Say what happened or what you’d change.";
export const MESSAGE_TOO_LONG = `Use ${formatCount(FEEDBACK_MAX_CHARS)} characters or fewer.`;

/**
 * The address of the page a message was sent from, from the first "/" on, so it can only ever name a page of
 * this site: never "//elsewhere.example", and nothing with a space or a line break in it.
 */
const pageSchema = z
  .string()
  .max(FEEDBACK_PAGE_MAX_CHARS)
  .regex(/^\/(?![/\\])[^\s\\]*$/);

/** The address the browser is at, as a message keeps it. Cut to what the server takes, so a long one is never the reason a message fails. */
export function pageOf(location: { pathname: string; search: string }): string {
  return `${location.pathname}${location.search}`.slice(0, FEEDBACK_PAGE_MAX_CHARS);
}

/**
 * A new message. Who sent it is never part of it: that comes from the sign-in. The words are plain text, kept
 * as typed and never read as HTML. The kind may be left out.
 */
export const newFeedbackSchema = z.strictObject({
  message: z.string().trim().min(1, MESSAGE_NEEDED).max(FEEDBACK_MAX_CHARS, MESSAGE_TOO_LONG),
  kind: z.enum(FEEDBACK_KINDS).nullable().default(null),
  page: pageSchema,
});

export type NewFeedback = z.infer<typeof newFeedbackSchema>;

/** A message as the person who sent it gets it back: the row that was saved. */
export const myFeedbackSchema = z.object({
  id: z.string(),
  kind: z.enum(FEEDBACK_KINDS).nullable(),
  message: z.string(),
  page: z.string(),
  createdAt: z.string(),
});

export type MyFeedback = z.infer<typeof myFeedbackSchema>;

/** What POST /feedback answers with. */
export const feedbackAnswerSchema = z.object({ feedback: myFeedbackSchema });

export type FeedbackAnswer = z.infer<typeof feedbackAnswerSchema>;

/** A message as an admin reads it, with who sent it. The username is null while the sender has none. */
export type AdminFeedback = MyFeedback & { username: string | null };
