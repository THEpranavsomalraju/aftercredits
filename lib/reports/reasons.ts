import { REPORT_DETAILS_MAX_CHARS, REPORT_REASONS } from "@/lib/config";
import { ask, refusal } from "@/lib/api/ask";
import type { NewReport } from "./wire";

// The browser's half of POST /api/v1/reports: the reasons the report window offers, and the one request it sends.

export type ReportReason = (typeof REPORT_REASONS)[number];

/** The reasons offered for a report on a review or on a person, in the order of REPORT_REASONS. */
export function reasonsFor(type: NewReport["target"]["type"]): ReportReason[] {
  return REPORT_REASONS.filter((reason) => (reason.on as readonly string[]).includes(type));
}

/**
 * The reason as it is kept and as an admin reads it: the words of the choice, then what the person typed, when
 * they typed anything. The reports table keeps one text, so the two travel together.
 */
export function reportReason(reason: ReportReason, details: string): string {
  const typed = details.trim().slice(0, REPORT_DETAILS_MAX_CHARS);
  return typed === "" ? reason.label : `${reason.label}: ${typed}`;
}

/** The line for a report that got no answer, or an answer with no reason we can show. */
export const REPORT_NOT_SENT = "The report didn’t send. Try again.";

/** What came of sending a report: saved, or why not, in words for the person. */
export type ReportSent = { ok: true } | { ok: false; reason: string };

/** Sends one report. Never throws: a lost connection, or an answer that is not JSON, is no answer. */
export async function sendReport(target: NewReport["target"], reason: string): Promise<ReportSent> {
  const answer = await ask("POST", "/api/v1/reports", { body: { target, reason } });
  if (!answer.answered) return { ok: false, reason: REPORT_NOT_SENT };
  if (answer.ok) return { ok: true };
  return { ok: false, reason: refusal(answer.body) ?? REPORT_NOT_SENT };
}
