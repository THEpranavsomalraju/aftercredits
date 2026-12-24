import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDatabase } from "@/lib/db";
import { logs, reviewAppeals, reviewChecks, reviewWatched } from "@/lib/db/schema";
import { REVIEW_IS_PUBLIC } from "@/lib/logs/saved";
import { reviewCheckConfigured } from "./ask";
import { HASH_NOW } from "./standing";
import type { MyReviewCheck, MyReviewCheckAnswer, WhyInThoughts } from "./wire";

// What the review check found in a person's own review, as they alone are shown it, and the two things they can
// say back: "This is a review" and "I watched it" (#44).
//
// EVERY FUNCTION TAKES THE WRITER'S ID, the one requireUser() gave, and reads or writes only a log with that
// user_id. A log that is somebody else's is answered exactly like one that does not exist: null.
//
// Everything is about the words the log has now. A row about other words (an older check, an appeal or an
// "I watched it" from before an edit) is not joined, so it is as if it were not there.
//
// They throw when the database cannot be reached. The caller decides what the person is told.

const forTheseWords = (table: typeof reviewChecks | typeof reviewAppeals | typeof reviewWatched) =>
  and(eq(table.logId, logs.id), eq(table.textHash, HASH_NOW));

/**
 * What a person is shown about the check of their own review. Null when the log is not theirs or does not exist.
 *
 * `check` is null when there is nothing to show: nobody else may read the review, so it was never sent, or there
 * are no answers about these words. `waiting` then says whether answers are on their way.
 */
export async function myReviewCheck(writerId: string, logId: string): Promise<MyReviewCheckAnswer | null> {
  const [row] = await getDatabase()
    .select({
      isPublic: REVIEW_IS_PUBLIC,
      rated: sql<boolean>`${logs.rating} is not null and not ${logs.didNotFinish}`,
      status: reviewChecks.status,
      passes: reviewChecks.passes,
      aboutFilm: reviewChecks.aboutFilm,
      reaction: reviewChecks.reaction,
      specific: reviewChecks.specific,
      notWatchedQuote: reviewChecks.notWatchedQuote,
      appeal: reviewAppeals.status,
      saidWatched: sql<boolean>`${reviewWatched.logId} is not null`,
    })
    .from(logs)
    .leftJoin(reviewChecks, forTheseWords(reviewChecks))
    .leftJoin(reviewAppeals, forTheseWords(reviewAppeals))
    .leftJoin(reviewWatched, forTheseWords(reviewWatched))
    .where(and(eq(logs.id, logId), eq(logs.userId, writerId)));
  if (!row) return null;

  if (!row.isPublic) return { check: null, waiting: false };
  // No answers about these words. They are on their way only where the check runs, and only when it has not
  // already tried and stored why it could not.
  if (row.status !== "checked") return { check: null, waiting: row.status === null && reviewCheckConfigured() };

  const moved = row.appeal === "moved";
  const inReviews = row.passes || moved;
  const check: MyReviewCheck = {
    sits: inReviews ? "reviews" : "thoughts",
    why: inReviews ? null : whyInThoughts(row),
    appeal: row.appeal === "open" ? "asked" : row.appeal === "kept" ? "kept" : moved ? "moved" : null,
    // Said only where it changes something: a rated, finished viewing whose rating is being left out.
    notWatched: row.notWatchedQuote !== null && !row.saidWatched && row.rated ? row.notWatchedQuote : null,
  };
  return { check, waiting: false };
}

/** Which of the three had no answer. With no mention of the film, the other two cannot count either. */
function whyInThoughts(answers: { aboutFilm: boolean | null; reaction: boolean | null; specific: boolean | null }): WhyInThoughts {
  if (!answers.aboutFilm) return "no-film";
  if (!answers.reaction && !answers.specific) return "no-reaction-or-specific";
  return answers.reaction ? "no-specific" : "no-reaction";
}

/**
 * "This is a review": the writer asks for a person to decide. It moves nothing by itself. Null when the log is
 * not theirs or does not exist, and "not-in-thoughts" when the review does not sit in Thoughts now, so there is
 * nothing to appeal. Otherwise what they are shown afterwards, read back from the database.
 *
 * ONCE FOR THE SAME WORDS. A second press, whatever was decided in between, saves nothing and answers with the
 * appeal as it stands. New words are a new text, and may be appealed once in their turn.
 */
export async function appealMyReview(writerId: string, logId: string): Promise<MyReviewCheckAnswer | "not-in-thoughts" | null> {
  const done = await getDatabase().transaction(async (transaction) => {
    // Held until the appeal is saved, so the words cannot change between this look and the save.
    const [log] = await transaction
      .select({ hash: HASH_NOW, isPublic: REVIEW_IS_PUBLIC })
      .from(logs)
      .where(and(eq(logs.id, logId), eq(logs.userId, writerId)))
      .for("update");
    if (!log) return null;

    const [checked] = await transaction
      .select({ passes: reviewChecks.passes })
      .from(reviewChecks)
      .where(and(eq(reviewChecks.logId, logId), eq(reviewChecks.textHash, log.hash), eq(reviewChecks.status, "checked")));
    const [appeal] = await transaction
      .select({ status: reviewAppeals.status })
      .from(reviewAppeals)
      .where(and(eq(reviewAppeals.logId, logId), eq(reviewAppeals.textHash, log.hash)));
    if (appeal) return "saved";
    if (!log.isPublic || !checked || checked.passes) return "not-in-thoughts";

    await transaction
      .insert(reviewAppeals)
      .values({ logId, textHash: log.hash, status: "open", askedAt: sql`now()`, decidedAt: null })
      // An appeal about words that are no longer there gives way to this one.
      .onConflictDoUpdate({ target: reviewAppeals.logId, set: { textHash: log.hash, status: "open", askedAt: sql`now()`, decidedAt: null } });
    return "saved";
  });
  return done === "saved" ? myReviewCheck(writerId, logId) : done;
}

/**
 * "I watched it": the writer's word against the check's reading that the text says they did not. It wins at
 * once and is kept for these words. Null when the log is not theirs or does not exist. Where the check read no
 * such thing in the words as they are now, nothing is saved. Either way the answer is what they are shown
 * afterwards, read back from the database.
 */
export async function sayIWatched(writerId: string, logId: string): Promise<MyReviewCheckAnswer | null> {
  const found = await getDatabase().transaction(async (transaction) => {
    const [log] = await transaction
      .select({ hash: HASH_NOW })
      .from(logs)
      .where(and(eq(logs.id, logId), eq(logs.userId, writerId)))
      .for("update");
    if (!log) return false;

    const [flagged] = await transaction
      .select({ logId: reviewChecks.logId })
      .from(reviewChecks)
      .where(and(eq(reviewChecks.logId, logId), eq(reviewChecks.textHash, log.hash), eq(reviewChecks.notWatched, true)));
    if (flagged) {
      await transaction
        .insert(reviewWatched)
        .values({ logId, textHash: log.hash, saidAt: sql`now()` })
        .onConflictDoUpdate({ target: reviewWatched.logId, set: { textHash: log.hash, saidAt: sql`now()` } });
    }
    return true;
  });
  return found ? myReviewCheck(writerId, logId) : null;
}
