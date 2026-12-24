import { z } from "zod";

// What the admin routes for the review check answer with (/api/v1/admin/review-checks). Only an admin gets these.

/** One answer as an admin reads it. `quote` is null for a no, and for a review nobody else may read now. */
const answerSchema = z.object({ present: z.boolean(), quote: z.string().nullable() });

export const adminReviewCheckSchema = z.object({
  logId: z.string(),
  checkedAt: z.string(),
  promptVersion: z.string(),
  model: z.string(),
  /** False when the review's words, the prompt or the model changed since: the answers are about something older. */
  current: z.boolean(),
  film: z.object({ title: z.string(), year: z.number().nullable() }),
  writer: z.object({ id: z.string(), username: z.string().nullable() }),
  /** The review's words. Null when nobody but its writer may read them now. */
  text: z.string().nullable(),
  status: z.enum(["checked", "not-checked"]),
  notCheckedReason: z.string().nullable(),
  /** Null when the review was not checked. */
  answers: z
    .object({ aboutFilm: answerSchema, reaction: answerSchema, specific: answerSchema, notWatched: answerSchema, passes: z.boolean() })
    .nullable(),
  tokens: z.object({ input: z.number(), output: z.number() }).nullable(),
});
export type AdminReviewCheck = z.infer<typeof adminReviewCheckSchema>;

export const reviewCheckCountsSchema = z.object({
  checked: z.number(),
  notChecked: z.number(),
  /** Of the checked: how many had all three, and how many had each. */
  passes: z.number(),
  aboutFilm: z.number(),
  reaction: z.number(),
  specific: z.number(),
  notWatched: z.number(),
  /** The reviews not checked, by reason. */
  notCheckedBy: z.record(z.string(), z.number()),
  /** Public reviews that still have to be asked about. */
  waiting: z.number(),
});
export type ReviewCheckCounts = z.infer<typeof reviewCheckCountsSchema>;

/** What GET /admin/review-checks answers with. `on` is false on a copy of the server with no key, where nothing is checked. */
export const adminReviewChecksAnswerSchema = z.object({
  on: z.boolean(),
  promptVersion: z.string(),
  model: z.string(),
  counts: reviewCheckCountsSchema,
  checks: z.array(adminReviewCheckSchema),
  more: z.boolean(),
});
export type AdminReviewChecksAnswer = z.infer<typeof adminReviewChecksAnswerSchema>;

/** What POST /admin/review-checks/run answers with: what came of the reviews it asked about, and how many still wait. */
export const reviewChecksRunAnswerSchema = z.object({
  run: z.object({ checked: z.number(), notChecked: z.number(), skipped: z.number() }),
  waiting: z.number(),
});
export type ReviewChecksRunAnswer = z.infer<typeof reviewChecksRunAnswerSchema>;
