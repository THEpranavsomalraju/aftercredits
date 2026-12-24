import { z } from "zod";

// What the routes for the review check answer with: the writer's own (/api/v1/me/logs/:id/review-check), which
// only the writer of that log gets, and the admins' (/api/v1/admin/review-checks, /api/v1/admin/review-appeals).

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
  /** `atCap` is true when it stopped because the day's checks are used up. The rest wait for tomorrow. */
  run: z.object({ checked: z.number(), notChecked: z.number(), skipped: z.number(), atCap: z.boolean() }),
  waiting: z.number(),
});
export type ReviewChecksRunAnswer = z.infer<typeof reviewChecksRunAnswerSchema>;

// ---------------------------------------------------------------------------------------------------------------
// The writer's own
// ---------------------------------------------------------------------------------------------------------------

/** What the check found in a person's own review, as they alone are shown it. */
export const myReviewCheckSchema = z.object({
  /** The tab it sits in on the film's page. */
  sits: z.enum(["reviews", "thoughts"]),
  /** For each of the three questions, the writer's own words the check found, or null when it found none. */
  found: z.object({ film: z.string().nullable(), reaction: z.string().nullable(), specific: z.string().nullable() }),
  /** Their "This is a review": asked and waiting for a person, or what the person decided. Null when they have not asked. */
  appeal: z.enum(["asked", "kept", "moved"]).nullable(),
  /**
   * The writer's own words that the check read as saying they did not watch or finish the film, while that keeps
   * their rating out of the Everyone score. Null when it read no such thing, and once they answer "I watched it".
   */
  notWatched: z.string().nullable(),
});
export type MyReviewCheck = z.infer<typeof myReviewCheckSchema>;

/**
 * What GET /me/logs/:id/review-check answers, and both of its writes. `check` is null when there is nothing to
 * show, and `waiting` is then true while answers about words just saved are on their way.
 */
export const myReviewCheckAnswerSchema = z.object({ check: myReviewCheckSchema.nullable(), waiting: z.boolean() });
export type MyReviewCheckAnswer = z.infer<typeof myReviewCheckAnswerSchema>;

// ---------------------------------------------------------------------------------------------------------------
// Appeals, for admins
// ---------------------------------------------------------------------------------------------------------------

/** One open appeal as an admin reads it: the review, its film, and what the check found, with the quotes. */
export const adminReviewAppealSchema = z.object({
  logId: z.string(),
  askedAt: z.string(),
  film: z.object({ id: z.string().nullable(), title: z.string(), year: z.number().nullable() }),
  writer: z.object({ username: z.string().nullable() }),
  text: z.string(),
  found: myReviewCheckSchema.shape.found,
});
export type AdminReviewAppeal = z.infer<typeof adminReviewAppealSchema>;

/** What GET /admin/review-appeals answers with: the oldest open appeals, and whether there are more. */
export const adminReviewAppealsAnswerSchema = z.object({ appeals: z.array(adminReviewAppealSchema), more: z.boolean() });
export type AdminReviewAppealsAnswer = z.infer<typeof adminReviewAppealsAnswerSchema>;

/** The two things a person can decide: the text is a review and moves to Reviews, or it stays in Thoughts. */
export const APPEAL_RULINGS = ["moved", "kept"] as const;
export const appealRulingSchema = z.object({ ruling: z.enum(APPEAL_RULINGS) });
export type AppealRuling = (typeof APPEAL_RULINGS)[number];

/** What POST /admin/review-appeals/:id answers with: the appeal as saved. */
export const appealRuledAnswerSchema = z.object({ appeal: z.object({ logId: z.string(), status: z.enum(APPEAL_RULINGS), decidedAt: z.string() }) });
export type AppealRuledAnswer = z.infer<typeof appealRuledAnswerSchema>;

/**
 * One ruling that overturned the check, as a test case in the shape of scripts/review-check/reviews.json: the
 * check said Thoughts, and a person said it is a review, so all three are true.
 */
export const overturnedCaseSchema = z.object({
  id: z.string(),
  category: z.literal("overturned"),
  film: z.string(),
  year: z.number().nullable(),
  text: z.string(),
  labels: z.object({ film: z.literal(true), reaction: z.literal(true), specific: z.literal(true), not_watched: z.boolean() }),
});
export type OverturnedCase = z.infer<typeof overturnedCaseSchema>;

/** What GET /admin/review-appeals/cases answers with. */
export const overturnedCasesAnswerSchema = z.object({ about: z.string(), reviews: z.array(overturnedCaseSchema) });
export type OverturnedCasesAnswer = z.infer<typeof overturnedCasesAnswerSchema>;
