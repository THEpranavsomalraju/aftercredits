import "server-only";
import { after } from "next/server";
import {
  REVIEW_CHECK_ASKS_AGAIN_AFTER_BAD_QUOTE,
  REVIEW_CHECK_CATCH_UP_AT_ONCE,
  REVIEW_CHECK_CATCH_UP_MAX,
  REVIEW_CHECK_WAITING_AT_ONCE,
  REVIEW_CHECK_WAITING_RUN_MS,
} from "@/lib/config";
import { databaseConfigured, logDatabaseFailure } from "@/lib/db";
import { overLimit } from "@/lib/limits";
import { askModel, reviewCheckConfigured } from "./ask";
import {
  alreadyAnswered,
  forgetCheck,
  forgetHidden,
  forgetHiddenOf,
  reviewNow,
  reviewsWaiting,
  reviewsWaitingOf,
  saveOutcome,
  type Outcome,
  type ReviewNow,
} from "./saved";
import { endTurn, keepTurn, takeTurn } from "./turn";
import { toVerdict } from "./verdict";

// When the review check runs, and what it does with one review (#44).
//
// WHEN IT RUNS. Every route that saves a log calls checkAfterSaving with the person it saved for, and that is
// the only thing a route has to do: it is not told which logs, or what changed. Once the answer has gone, the
// person's public reviews that have no answers are asked about (checkWaitingOf), a few at a time. So a new log,
// an edit, a private review being published, an import and a restore from a download all take the same road, and
// a review that a run did not get to is simply still waiting for the next one. lib/reviews/check/paths.test.ts
// lists the routes that save logs and fails when one of them does not call it.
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

/** What came of one log, and whether a limit is why it was not asked about. */
type One = { result: CheckResult; held: boolean };

/**
 * Checks the review of one log as it is in the database now. The writer's own limit and the limit for the whole
 * site both hold: over either, the review is marked not checked, and is asked about again when there is room.
 *
 * Only a public review is ever sent: REVIEW_IS_PUBLIC decides, read from the database here and not from what a
 * browser sent. It never throws.
 */
async function checkOne(logId: string): Promise<One> {
  try {
    const review = await reviewToAsk(logId);
    if (typeof review === "string") return { result: review, held: false };

    if ((await overLimit("review-check", review.writerId, { whenDown: "refuse" })) !== null) {
      return { result: await save(logId, review, { checked: false, reason: "person-limit", tokens: null }), held: true };
    }
    if (await overDailyCap()) return { result: await save(logId, review, { checked: false, reason: "daily-cap", tokens: null }), held: true };
    return { result: await askAndSave(logId, review), held: false };
  } catch (error) {
    logDatabaseFailure(error);
    return { result: "failed", held: false };
  }
}

/** Checks the review of one log, as checkOne does, and says what came of it. It never throws. */
export async function checkReviewOf(logId: string): Promise<CheckResult> {
  if (!reviewCheckConfigured() || !databaseConfigured()) return "off";
  return (await checkOne(logId)).result;
}

/**
 * What one run through a person's waiting reviews did. `stopped` says why it ended with reviews perhaps still
 * waiting, or is null when it got to the end of them:
 * - "off": this copy of the server has no key or no database.
 * - "busy": another run for this person holds the turn. That run looks again before it ends.
 * - "limit": the person's limit or the day's cap for everyone is used up.
 * - "time": the run had been going REVIEW_CHECK_WAITING_RUN_MS.
 * - "failed": the database could not be read or written.
 */
export type WaitingRun = { checked: number; notChecked: number; skipped: number; stopped: null | "off" | "busy" | "limit" | "time" | "failed" };

/**
 * Asks about one person's public reviews that have no answers yet, REVIEW_CHECK_WAITING_AT_ONCE at a time, until
 * none wait, a limit is reached or REVIEW_CHECK_WAITING_RUN_MS have passed. It never throws.
 *
 * WHAT WAITS is worked out from the database each time (reviewsWaitingOf): a public review with no answers about
 * the words it has now. Nothing is written to say a review is in a queue, so there is no queue to lose. A run the
 * host stopped half-way leaves the rest exactly as they were, and the next run asks about them.
 *
 * ONE RUN AT A TIME FOR A PERSON (./turn.ts). An import is many requests, and each starts a run. Only one holds
 * the turn. The others end at once ("busy"), and the one that holds it reads the list again before each set of
 * questions and once more after giving the turn back, so what the others saved is asked about too.
 *
 * `saved` is for a run that follows a save: what an earlier check stored for a review that is now hidden is
 * deleted first, so no quote outlives the review being made private.
 */
export async function checkWaitingOf(writerId: string, { saved = false }: { saved?: boolean } = {}): Promise<WaitingRun> {
  const run: WaitingRun = { checked: 0, notChecked: 0, skipped: 0, stopped: null };
  if (!reviewCheckConfigured() || !databaseConfigured()) return { ...run, stopped: "off" };
  const endBy = Date.now() + REVIEW_CHECK_WAITING_RUN_MS;
  // Asked about in this run. Never asked about twice in one run, whatever the database says, so a run always ends.
  const asked = new Set<string>();
  const next = async () => (await reviewsWaitingOf(writerId, REVIEW_CHECK_WAITING_AT_ONCE)).filter((logId) => !asked.has(logId));

  try {
    if (saved) await forgetHiddenOf(writerId);
    // Each time round is one turn. It goes round again only when a review came to wait while the turn was being given back.
    while ((await next()).length > 0) {
      const turn = await takeTurn(writerId);
      if (!turn) return { ...run, stopped: "busy" };
      try {
        for (let waiting = await next(); waiting.length > 0 && run.stopped === null; waiting = await next()) {
          if (Date.now() >= endBy) run.stopped = "time";
          else if (!(await keepTurn(turn))) run.stopped = "busy";
          else {
            for (const logId of waiting) asked.add(logId);
            const results = await Promise.all(waiting.map(async (logId) => ({ logId, ...(await checkOne(logId)) })));
            for (const { logId, result, held } of results) {
              if (result === "checked") run.checked += 1;
              else if (result === "not-checked") run.notChecked += 1;
              else run.skipped += 1;
              if (held) run.stopped = "limit";
              else if (result === "failed") run.stopped = "failed";
              // The words changed while the model was reading. The new words have not been asked about.
              else if (result === "changed") asked.delete(logId);
            }
          }
        }
      } finally {
        await endTurn(turn).catch(failed);
      }
      if (run.stopped !== null) return run;
    }
    return run;
  } catch (error) {
    logDatabaseFailure(error);
    return { ...run, stopped: "failed" };
  }
}

/**
 * FOR EVERY ROUTE THAT SAVES A LOG: has the person's waiting reviews checked once the answer has been sent, so a
 * save is never slower and never fails because of the check. Call it after the save succeeded, with the person
 * requireUser() gave. The route says nothing about which logs it saved: the database says which reviews wait.
 *
 * It is best effort, as `after` is: if the server stops before the run ends, the reviews it did not get to are
 * still waiting, and the person's next save or visit asks about them (checkOnVisit). So does the admins' catch-up.
 */
export function checkAfterSaving(writerId: string): void {
  if (!reviewCheckConfigured() || !databaseConfigured()) return;
  after(() => checkWaitingOf(writerId, { saved: true }));
}

/**
 * For the route a page asks the person's logs from (GET /me/logs): the same run, started by a visit. It is how
 * reviews that a run did not get to are asked about without the person saving anything: a long import, a run
 * the host stopped, a check that failed in a way that may pass. With nothing waiting it is one read.
 */
export function checkOnVisit(writerId: string): void {
  if (!reviewCheckConfigured() || !databaseConfigured()) return;
  after(() => checkWaitingOf(writerId));
}

/** What one catch-up did. `atCap` is true when it stopped because the day's checks are used up. */
export type CatchUp = { checked: number; notChecked: number; skipped: number; atCap: boolean };

/**
 * For admins: asks about public reviews that have no answers yet, whoever wrote them: ones whose check never
 * ended and whose writer has not been back, ones asked under an older prompt. REVIEW_CHECK_CATCH_UP_MAX at most
 * for one call. It also deletes what was stored for reviews that have been hidden since.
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
