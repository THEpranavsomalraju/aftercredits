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
 * An open report as an admin reads it. `review` and `person` are null when the report points at nothing an
 * admin may read: a review that does not exist or is private, or a username nobody has.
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
      review: z.object({ writer: adminPersonSchema, text: z.string(), removed: z.boolean() }).nullable(),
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

export type AdminReportsAnswer = z.infer<typeof adminReportsAnswerSchema>;

/** What POST /admin/reports/:id/close answers with: the report as saved. */
export const closedReportAnswerSchema = z.object({ report: z.object({ id: z.string(), status: z.literal("closed") }) });

export type ClosedReportAnswer = z.infer<typeof closedReportAnswerSchema>;

/** What POST /admin/reviews/:id/remove answers with: the review's id and the moment it was removed, as saved. */
export const removedReviewAnswerSchema = z.object({ review: z.object({ id: z.string(), removedAt: z.string() }) });

export type RemovedReviewAnswer = z.infer<typeof removedReviewAnswerSchema>;
