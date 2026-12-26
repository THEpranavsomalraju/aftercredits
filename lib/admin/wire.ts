import { z } from "zod";
import { idSchema } from "@/lib/logs/wire";

// What the routes under /api/v1/admin take and answer. Only an admin ever gets these answers.

/** The id in an admin route's address: a report's, or a review's. */
export const adminIdSchema = z.object({ id: idSchema });

/** What an admin decided about a report. */
export const REPORT_OUTCOMES = ["review-removed", "no-action"] as const;

/** What POST /admin/reports/:id/close takes. */
export const closeReportSchema = z.strictObject({ outcome: z.enum(REPORT_OUTCOMES) });

/** A person as an admin sees them: their account's id and their username, when they have one. */
const adminPersonSchema = z.object({ id: z.string(), username: z.string().nullable() });

/**
 * What an admin may read of a reported review's words:
 * - "shown": anyone may read them, or could until an admin removed them. `text` holds them.
 * - "private": their writer keeps them private. An admin never reads those.
 * - "gone": the log has no words now. Its writer cleared them, and can write them back.
 */
export const REVIEW_WORDS = ["shown", "private", "gone"] as const;

/**
 * An open report as an admin reads it. `review` is null only when no log has that id, and `person` only when
 * no account has it. A log whose words are private or gone is still named, with its writer and no words, so an
 * admin can tell a report on a review that was hidden from a report on nothing.
 */
export const adminReportSchema = z.object({
  id: z.string(),
  /** Null once the person who reported deleted their account. */
  reporter: adminPersonSchema.nullable(),
  reason: z.string(),
  createdAt: z.string(),
  target: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("review"),
      id: z.string(),
      review: z.object({ writer: adminPersonSchema, words: z.enum(REVIEW_WORDS), text: z.string().nullable(), removed: z.boolean() }).nullable(),
    }),
    z.object({
      type: z.literal("person"),
      id: z.string(),
      person: z.object({ username: z.string().nullable(), displayName: z.string().nullable() }).nullable(),
    }),
  ]),
});

export type AdminReport = z.infer<typeof adminReportSchema>;

/** What GET /admin/reports answers with: the oldest open reports, and whether there are more behind them. */
export const adminReportsAnswerSchema = z.object({ reports: z.array(adminReportSchema), more: z.boolean() });

export type ReportOutcome = (typeof REPORT_OUTCOMES)[number];

export type AdminReportsAnswer = z.infer<typeof adminReportsAnswerSchema>;

/** What POST /admin/reports/:id/close answers with: the report as saved. */
export const closedReportAnswerSchema = z.object({ report: z.object({ id: z.string(), status: z.string() }) });

export type ClosedReportAnswer = z.infer<typeof closedReportAnswerSchema>;

/** What POST /admin/reviews/:id/remove answers with: the review's id and the moment it was removed, as saved. */
export const removedReviewAnswerSchema = z.object({ review: z.object({ id: z.string(), removedAt: z.string() }) });

export type RemovedReviewAnswer = z.infer<typeof removedReviewAnswerSchema>;

/** What POST /admin/people/:username/picture/remove answers with: the person, who now has no picture. */
export const removedPictureAnswerSchema = z.object({ person: z.object({ username: z.string(), picture: z.null() }) });

export type RemovedPictureAnswer = z.infer<typeof removedPictureAnswerSchema>;
