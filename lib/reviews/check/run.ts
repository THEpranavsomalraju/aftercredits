import "server-only";
import { after } from "next/server";
import { REVIEW_CHECK_ASKS_AGAIN_AFTER_BAD_QUOTE, REVIEW_CHECK_CATCH_UP_AT_ONCE, REVIEW_CHECK_CATCH_UP_MAX } from "@/lib/config";
import { databaseConfigured, logDatabaseFailure } from "@/lib/db";
import { overLimit } from "@/lib/limits";
import { askModel, reviewCheckConfigured } from "./ask";
import { alreadyAnswered, forgetCheck, forgetHidden, reviewNow, reviewsWaiting, saveOutcome, type Outcome, type ReviewNow } from "./saved";
import { toVerdict } from "./verdict";

// When the review check runs, and what it does with one review (#44).
//
// What the stored answers do is in ./standing.ts: which tab a review sits in, and whether its rating is counted.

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
 * The review of a log when it is one to ask about now, or why it is not: nobody else may read it (and what an
 * earlier check stored is deleted), or these words were answered already.
 */
async function reviewToAsk(logId: string): Promise<ReviewNow | "no-review" | "unchanged"> {
  const review = await reviewNow(logId);
  if (!review || !review.isPublic) {
    if (review) await forgetCheck(logId);
    return "no-review";
  }
  return (await alreadyAnswered(logId, review.text)) ? "unchanged" : review;
}

/** True when the whole site has used up its checks for the day. Asking counts as one. A limit that cannot be counted refuses, because each question costs money. */
async function overDailyCap(): Promise<boolean> {
  return (await overLimit("review-check-all", EVERYONE, { whenDown: "refuse" })) !== null;
}

/**
 * Asks the model about one review and saves what it found, or why it found nothing.
 *
 * When a yes came with words that are not in the review, the model is asked once more
 * (REVIEW_CHECK_ASKS_AGAIN_AFTER_BAD_QUOTE), and the first answers whose quotes are all in the review are the
 * ones kept. If none are, the first answers stand, with each such yes a no. The tokens of every ask are stored.
 * The extra ask is not counted against the limits: it is rare, and it is the check's own doing, not the writer's.
 */
async function askAndSave(logId: string, review: ReviewNow): Promise<CheckResult> {
  const toCheck = { text: review.text, filmTitle: review.filmTitle, filmYear: review.filmYear };
  const first = await askModel(toCheck);
  if (!first.answered) return save(logId, review, { checked: false, reason: first.reason, tokens: first.tokens });

  let verdict = toVerdict(first.answer, review.text);
  const tokens = { ...first.tokens };
  for (let again = 0; again < REVIEW_CHECK_ASKS_AGAIN_AFTER_BAD_QUOTE && verdict.unverified.length > 0; again += 1) {
    const next = await askModel(toCheck);
    if (next.tokens) {
      tokens.input += next.tokens.input;
      tokens.output += next.tokens.output;
    }
    if (!next.answered) break;
    const nextVerdict = toVerdict(next.answer, review.text);
    if (nextVerdict.unverified.length === 0) verdict = nextVerdict;
  }
  return save(logId, review, { checked: true, verdict, tokens });
}

async function save(logId: string, review: ReviewNow, outcome: Outcome): Promise<CheckResult> {
  const saved = await saveOutcome(logId, review.text, outcome);
  if (!saved) return "changed";
  return saved.status === "checked" ? "checked" : "not-checked";
}

/**
 * Checks the review of one log as it is in the database now, for the person who has just saved it. The writer's
 * own limit and the limit for the whole site both hold: over either, the review is marked not checked.
 *
 * Only a public review is ever sent: REVIEW_IS_PUBLIC decides, read from the database here and not from what a
 * browser sent. It never throws.
 */
export async function checkReviewOf(logId: string): Promise<CheckResult> {
  if (!reviewCheckConfigured() || !databaseConfigured()) return "off";
  try {
    const review = await reviewToAsk(logId);
    if (typeof review === "string") return review;

    if ((await overLimit("review-check", review.writerId, { whenDown: "refuse" })) !== null) {
      return await save(logId, review, { checked: false, reason: "person-limit", tokens: null });
    }
    if (await overDailyCap()) return await save(logId, review, { checked: false, reason: "daily-cap", tokens: null });
    return await askAndSave(logId, review);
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

/** What one catch-up did. `atCap` is true when it stopped because the day's checks are used up. */
export type CatchUp = { checked: number; notChecked: number; skipped: number; atCap: boolean };

/**
 * Asks about public reviews that have no answers yet: ones that came in a file (a batch is never checked on the
 * way in), ones whose check never ended, ones asked under an older prompt. REVIEW_CHECK_CATCH_UP_MAX at most for
 * one call. It also deletes what was stored for reviews that have been hidden since.
 *
 * OLDEST FIRST, WITHIN THE DAY'S CAP. The reviews come in reviewsWaiting's order: never tried first, the oldest
 * log first. Each takes its place under the cap in that order, one after another, before anything is asked, so
 * when the cap runs out it is the newer ones that wait. A review the cap holds back here is left exactly as it
 * was, with no row, and keeps its place for the next day. Only the asking is done a few at a time. The writer's
 * own limit does not hold here: it is for a person saving by hand.
 */
export async function catchUp(): Promise<CatchUp> {
  const run: CatchUp = { checked: 0, notChecked: 0, skipped: 0, atCap: false };
  // First, so that no quote outlives the review it was taken from being hidden.
  await forgetHidden();
  const waiting = await reviewsWaiting(REVIEW_CHECK_CATCH_UP_MAX);
  for (let at = 0; at < waiting.length && !run.atCap; at += REVIEW_CHECK_CATCH_UP_AT_ONCE) {
    const toAsk: { logId: string; review: ReviewNow }[] = [];
    for (const logId of waiting.slice(at, at + REVIEW_CHECK_CATCH_UP_AT_ONCE)) {
      const review = await reviewToAsk(logId).catch(failed);
      if (typeof review === "string") run.skipped += 1;
      else if (await overDailyCap()) {
        run.atCap = true;
        break;
      } else toAsk.push({ logId, review });
    }
    const results = await Promise.all(toAsk.map(({ logId, review }) => askAndSave(logId, review).catch(failed)));
    for (const result of results) {
      if (result === "checked") run.checked += 1;
      else if (result === "not-checked") run.notChecked += 1;
      else run.skipped += 1;
    }
  }
  return run;
}

/** One review whose reading or saving broke. The reason goes to the server's log, and the catch-up goes on. */
function failed(error: unknown): "failed" {
  logDatabaseFailure(error);
  return "failed";
}
