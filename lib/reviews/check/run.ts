import "server-only";
import { after } from "next/server";
import { REVIEW_CHECK_CATCH_UP_AT_ONCE, REVIEW_CHECK_CATCH_UP_MAX } from "@/lib/config";
import { databaseConfigured, logDatabaseFailure } from "@/lib/db";
import { overLimit } from "@/lib/limits";
import { askModel, reviewCheckConfigured } from "./ask";
import { alreadyAnswered, forgetCheck, forgetHidden, reviewNow, reviewsWaiting, saveOutcome, type Outcome } from "./saved";
import { toVerdict } from "./verdict";

// When the review check runs, and what it does with one review (#44).
//
// IN SHADOW. The answers are stored and shown to admins only. Nothing a visitor sees reads them, and no score does.

/**
 * What came of looking at one log:
 * - "off": this copy of the server has no key or no database, so nothing is checked.
 * - "no-review": the log is gone, or nobody but its writer may read its words. Nothing was sent, and what an
 *   earlier check stored is deleted.
 * - "unchanged": these words were answered already under this prompt. Nothing was sent.
 * - "checked": the model answered, and the answers are saved.
 * - "not-checked": there are no answers, and the reason is saved. The review itself is untouched.
 * - "changed": the words changed while the model was reading, so nothing was saved. The save that changed them asks again.
 * - "failed": the database could not be read or written. Nothing was saved.
 */
export type CheckResult = "off" | "no-review" | "unchanged" | "checked" | "not-checked" | "changed" | "failed";

/** The one count for the whole site is kept under this name, where a person's count is kept under their id. */
const EVERYONE = "everyone";

/**
 * Checks the review of one log as it is in the database now. `forPerson` is false for the admins' catch-up, which
 * is not held to the writer's own limit. The limit for the whole site always holds.
 *
 * Only a public review is ever sent: REVIEW_IS_PUBLIC decides, read from the database here and not from what a
 * browser sent. It never throws.
 */
export async function checkReviewOf(logId: string, forPerson = true): Promise<CheckResult> {
  if (!reviewCheckConfigured() || !databaseConfigured()) return "off";
  try {
    const review = await reviewNow(logId);
    if (!review || !review.isPublic) {
      if (review) await forgetCheck(logId);
      return "no-review";
    }
    if (await alreadyAnswered(logId, review.text)) return "unchanged";

    // A limit that cannot be counted refuses, because each question costs money. The review is saved either way.
    let outcome: Outcome;
    if (forPerson && (await overLimit("review-check", review.writerId, { whenDown: "refuse" })) !== null) {
      outcome = { checked: false, reason: "person-limit", tokens: null };
    } else if ((await overLimit("review-check-all", EVERYONE, { whenDown: "refuse" })) !== null) {
      outcome = { checked: false, reason: "daily-cap", tokens: null };
    } else {
      const asked = await askModel({ text: review.text, filmTitle: review.filmTitle, filmYear: review.filmYear });
      outcome = asked.answered
        ? { checked: true, verdict: toVerdict(asked.answer, review.text), tokens: asked.tokens }
        : { checked: false, reason: asked.reason, tokens: asked.tokens };
    }

    const saved = await saveOutcome(logId, review.text, outcome);
    if (!saved) return "changed";
    return saved.status === "checked" ? "checked" : "not-checked";
  } catch (error) {
    logDatabaseFailure(error);
    return "failed";
  }
}

/**
 * For a route that has just saved a log: checks its review once the answer has been sent, so the save is never
 * slower and never fails because of the check. Call it after the save succeeded, with the id the database gave back.
 *
 * It is best effort, as `after` is: if the server stops before the check ends, nothing is stored for these words,
 * and the review is among those the admins' catch-up asks about (catchUp).
 */
export function checkAfterSaving(logId: string): void {
  if (!reviewCheckConfigured() || !databaseConfigured()) return;
  after(() => checkReviewOf(logId));
}

/**
 * Asks about public reviews that have no answers yet: ones that came in a file, ones whose check never ended,
 * ones asked under an older prompt. REVIEW_CHECK_CATCH_UP_MAX at most for one call, a few at a time. It also
 * deletes what was stored for reviews that have been hidden since.
 */
export async function catchUp(): Promise<{ checked: number; notChecked: number; skipped: number }> {
  const run = { checked: 0, notChecked: 0, skipped: 0 };
  // First, so that no quote outlives the review it was taken from being hidden.
  await forgetHidden();
  const waiting = await reviewsWaiting(REVIEW_CHECK_CATCH_UP_MAX);
  for (let at = 0; at < waiting.length; at += REVIEW_CHECK_CATCH_UP_AT_ONCE) {
    const results = await Promise.all(waiting.slice(at, at + REVIEW_CHECK_CATCH_UP_AT_ONCE).map((logId) => checkReviewOf(logId, false)));
    for (const result of results) {
      if (result === "checked") run.checked += 1;
      else if (result === "not-checked") run.notChecked += 1;
      else run.skipped += 1;
    }
  }
  return run;
}
