import { z } from "zod";
import { REPORT_REASON_MAX_CHARS, USERNAME_MAX_CHARS, USERNAME_MIN_CHARS } from "@/lib/config";
import { formatCount } from "@/lib/format";
import { idSchema } from "@/lib/logs/wire";

// What POST /api/v1/reports takes and answers.

/** What can be reported. The names are the ones the reports table keeps in target_type. */
export const REPORT_TARGET_TYPES = ["review", "person"] as const;

export const REASON_NEEDED = "Say what’s wrong.";
export const REASON_TOO_LONG = `Use ${formatCount(REPORT_REASON_MAX_CHARS)} characters or fewer.`;

/**
 * A username as a report names it: the characters and lengths a username can have, and no more. A name nobody
 * can take is not refused here, because a report on it is answered like a report on anyone.
 */
const reportedUsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.string().regex(/^[a-z0-9_]+$/).min(USERNAME_MIN_CHARS).max(USERNAME_MAX_CHARS));

/**
 * A new report. A review is named by its id, and a person by their username, because that is all a reader
 * ever gets of either. The reason is plain text: it is kept as typed and never read as HTML.
 */
export const newReportSchema = z.strictObject({
  target: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("review"), id: idSchema }),
    z.strictObject({ type: z.literal("person"), username: reportedUsernameSchema }),
  ]),
  reason: z.string().trim().min(1, REASON_NEEDED).max(REPORT_REASON_MAX_CHARS, REASON_TOO_LONG),
});

export type NewReport = z.infer<typeof newReportSchema>;

/**
 * A report as the person who made it gets it back. It says what kind of thing was reported and never which
 * row the report points at, so the answer is the same whether or not that review or person can be found.
 */
export const myReportSchema = z.object({
  id: z.string(),
  targetType: z.enum(REPORT_TARGET_TYPES),
  reason: z.string(),
  status: z.enum(["open", "closed"]),
  createdAt: z.string(),
});

export type MyReport = z.infer<typeof myReportSchema>;

/** What POST /reports answers with: the report as saved. */
export const reportAnswerSchema = z.object({ report: myReportSchema });

export type ReportAnswer = z.infer<typeof reportAnswerSchema>;
