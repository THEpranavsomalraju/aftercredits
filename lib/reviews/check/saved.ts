import "server-only";
import { createHash } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { ADMIN_REVIEW_CHECKS_PAGE_SIZE, REVIEW_CHECK_MODEL, REVIEW_CHECK_TRY_AGAIN_MINUTES } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { films, logs, profiles, reviewChecks } from "@/lib/db/schema";
import { REVIEW_IS_PUBLIC } from "@/lib/logs/saved";
import type { NotAskedReason, Tokens } from "./ask";
import { REVIEW_CHECK_PROMPT_VERSION } from "./prompt";
import { HASH_NOW } from "./standing";
import type { Found, Verdict } from "./verdict";
import type { AdminReviewCheck, ReviewCheckCounts } from "./wire";

// The review check's rows in the database: one for a log, holding the newest answers (review_checks).
//
// Nothing here checks who is asking. The check itself runs as the server, after a person's own save, and the
// reads are for admins: every route that calls them has requireAdmin() as its first line.
//
// They throw when the database cannot be reached. The caller decides what happens then.

/** Why a review has no answers: the model's reasons, and the two limits. */
export const NOT_CHECKED_REASONS = ["refusal", "max-tokens", "bad-answer", "timeout", "rate-limited", "api-error", "person-limit", "daily-cap"] as const;
export type NotCheckedReason = NotAskedReason | "person-limit" | "daily-cap";

/**
 * The reasons that asking again cannot change. A review the model declined to read, or whose answer ran out of
 * room, would get the same again, so it waits for new words or a new prompt.
 */
const REASONS_THAT_STAY: readonly string[] = ["refusal", "max-tokens"];

/** The hash stored beside the answers: SHA-256 of the review's words, in hex. */
export function hashOf(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}


/** A log's review as the check needs it: the words, whether anyone may read them, and the film. */
export type ReviewNow = { writerId: string; text: string; isPublic: boolean; filmTitle: string; filmYear: number | null };

/** The review of one log as the database holds it now. Null when there is no such log. */
export async function reviewNow(logId: string): Promise<ReviewNow | null> {
  const [row] = await getDatabase()
    .select({ writerId: logs.userId, text: logs.review, isPublic: REVIEW_IS_PUBLIC, filmTitle: films.title, filmYear: films.year })
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .where(eq(logs.id, logId));
  return row ?? null;
}

/**
 * True when these words have been dealt with under this prompt and model, so they are not sent again: they were
 * checked, or the reason they were not is one that asking again cannot change.
 */
export async function alreadyAnswered(logId: string, text: string): Promise<boolean> {
  const [row] = await getDatabase()
    .select({ status: reviewChecks.status, reason: reviewChecks.notCheckedReason })
    .from(reviewChecks)
    .where(
      and(
        eq(reviewChecks.logId, logId),
        eq(reviewChecks.textHash, hashOf(text)),
        eq(reviewChecks.promptVersion, REVIEW_CHECK_PROMPT_VERSION),
        eq(reviewChecks.model, REVIEW_CHECK_MODEL),
      ),
    );
  if (!row) return false;
  return row.status === "checked" || REASONS_THAT_STAY.includes(row.reason ?? "");
}

/** What was found, or why nothing was. */
export type Outcome = { checked: true; verdict: Verdict; tokens: Tokens } | { checked: false; reason: NotCheckedReason; tokens: Tokens | null };

export type SavedCheck = Pick<typeof reviewChecks.$inferSelect, "logId" | "status" | "notCheckedReason" | "passes" | "promptVersion" | "textHash">;

/**
 * Saves the outcome for a log, in place of what was there, and gives back the row as saved. Null, and nothing is
 * saved, when the log is gone or its review is no longer these words or no longer public: the answers would be
 * about words that are not there, and the save that changed them asks again by itself.
 */
export async function saveOutcome(logId: string, text: string, outcome: Outcome): Promise<SavedCheck | null> {
  const quote = (found: Found | undefined) => found?.quote ?? null;
  const verdict = outcome.checked ? outcome.verdict : undefined;
  const tokens = outcome.tokens;
  const a = {
    promptVersion: REVIEW_CHECK_PROMPT_VERSION,
    model: REVIEW_CHECK_MODEL,
    textHash: hashOf(text),
    status: outcome.checked ? "checked" : "not-checked",
    notCheckedReason: outcome.checked ? null : outcome.reason,
    aboutFilm: verdict?.aboutFilm.present ?? null,
    aboutFilmQuote: quote(verdict?.aboutFilm),
    reaction: verdict?.reaction.present ?? null,
    reactionQuote: quote(verdict?.reaction),
    specific: verdict?.specific.present ?? null,
    specificQuote: quote(verdict?.specific),
    notWatched: verdict?.notWatched.present ?? null,
    notWatchedQuote: quote(verdict?.notWatched),
    passes: verdict?.passes ?? null,
    inputTokens: tokens?.input ?? null,
    outputTokens: tokens?.output ?? null,
  };

  return getDatabase().transaction(async (transaction) => {
    // Held until the row is saved, so the words cannot change between this look and the save.
    const [still] = await transaction
      .select({ id: logs.id })
      .from(logs)
      .where(and(eq(logs.id, logId), eq(logs.review, text), REVIEW_IS_PUBLIC))
      .for("update");
    if (!still) return null;

    const [saved] = await transaction
      .insert(reviewChecks)
      // Each column is named, twice, because Drizzle quietly leaves out a key that has no column.
      .values({
        logId,
        promptVersion: a.promptVersion,
        model: a.model,
        textHash: a.textHash,
        status: a.status,
        notCheckedReason: a.notCheckedReason,
        aboutFilm: a.aboutFilm,
        aboutFilmQuote: a.aboutFilmQuote,
        reaction: a.reaction,
        reactionQuote: a.reactionQuote,
        specific: a.specific,
        specificQuote: a.specificQuote,
        notWatched: a.notWatched,
        notWatchedQuote: a.notWatchedQuote,
        passes: a.passes,
        inputTokens: a.inputTokens,
        outputTokens: a.outputTokens,
      })
      .onConflictDoUpdate({
        target: reviewChecks.logId,
        set: {
          promptVersion: a.promptVersion,
          model: a.model,
          textHash: a.textHash,
          status: a.status,
          notCheckedReason: a.notCheckedReason,
          aboutFilm: a.aboutFilm,
          aboutFilmQuote: a.aboutFilmQuote,
          reaction: a.reaction,
          reactionQuote: a.reactionQuote,
          specific: a.specific,
          specificQuote: a.specificQuote,
          notWatched: a.notWatched,
          notWatchedQuote: a.notWatchedQuote,
          passes: a.passes,
          inputTokens: a.inputTokens,
          outputTokens: a.outputTokens,
          checkedAt: sql`now()`,
        },
      })
      .returning({
        logId: reviewChecks.logId,
        status: reviewChecks.status,
        notCheckedReason: reviewChecks.notCheckedReason,
        passes: reviewChecks.passes,
        promptVersion: reviewChecks.promptVersion,
        textHash: reviewChecks.textHash,
      });
    return saved;
  });
}

/**
 * Deletes what was found in a log's review. For a review that is no longer public: the quotes are pieces of
 * words that only their writer may read now. Gives the log's id when there was a row.
 */
export async function forgetCheck(logId: string): Promise<string | null> {
  const [gone] = await getDatabase().delete(reviewChecks).where(eq(reviewChecks.logId, logId)).returning({ logId: reviewChecks.logId });
  return gone?.logId ?? null;
}

/**
 * Deletes what was found in every review that is no longer public, however it came to be hidden: a batch, an
 * admin removing it, or a save whose own clean-up never ran. Gives how many rows went.
 */
export async function forgetHidden(): Promise<number> {
  const gone = await getDatabase()
    .delete(reviewChecks)
    .where(sql`${reviewChecks.logId} in (select ${logs.id} from ${logs} where not ${REVIEW_IS_PUBLIC})`)
    .returning({ logId: reviewChecks.logId });
  return gone.length;
}

/** The same as forgetHidden, for one person's reviews: after a save of theirs that may have hidden one. */
export async function forgetHiddenOf(writerId: string): Promise<number> {
  const gone = await getDatabase()
    .delete(reviewChecks)
    .where(sql`${reviewChecks.logId} in (select ${logs.id} from ${logs} where ${logs.userId} = ${writerId} and not ${REVIEW_IS_PUBLIC})`)
    .returning({ logId: reviewChecks.logId });
  return gone.length;
}

// ---------------------------------------------------------------------------------------------------------------
// For admins
// ---------------------------------------------------------------------------------------------------------------

/** True for a row that is about the words the log has now, asked with the prompt and model in use now. */
const IS_CURRENT = sql<boolean>`(
  ${reviewChecks.textHash} = ${HASH_NOW}
  and ${reviewChecks.promptVersion} = ${REVIEW_CHECK_PROMPT_VERSION}
  and ${reviewChecks.model} = ${REVIEW_CHECK_MODEL}
)`;

/** True for a public review that still has to be asked about: it has no row, or its row is old or may be tried again. */
const IS_WAITING = sql<boolean>`(${REVIEW_IS_PUBLIC} and not coalesce(
  ${IS_CURRENT} and (${reviewChecks.status} = 'checked' or ${reviewChecks.notCheckedReason} in (${sql.join(REASONS_THAT_STAY.map((reason) => sql`${reason}`), sql`, `)})),
  false
))`;

/**
 * Up to `limit` public reviews that still have to be asked about, as log ids: those never tried first, oldest
 * log first, then those tried longest ago.
 */
export async function reviewsWaiting(limit: number): Promise<string[]> {
  const rows = await getDatabase()
    .select({ id: logs.id })
    .from(logs)
    .leftJoin(reviewChecks, eq(reviewChecks.logId, logs.id))
    .where(IS_WAITING)
    .orderBy(sql`${reviewChecks.checkedAt} asc nulls first`, asc(logs.createdAt), asc(logs.id))
    .limit(limit);
  return rows.map((row) => row.id);
}

/**
 * True for a review whose check gave no answers about the words it has now, and did so less than
 * REVIEW_CHECK_TRY_AGAIN_MINUTES ago: a timeout, a limit. It is asked about again, but not yet.
 */
const TRIED_JUST_NOW = sql<boolean>`coalesce(
  ${reviewChecks.status} = 'not-checked' and ${reviewChecks.textHash} = ${HASH_NOW}
    and ${reviewChecks.checkedAt} > now() - make_interval(mins => ${REVIEW_CHECK_TRY_AGAIN_MINUTES}::int),
  false
)`;

/**
 * Up to `limit` of one person's public reviews that still have to be asked about, as log ids, in reviewsWaiting's
 * order. One whose check failed a moment ago is left out until REVIEW_CHECK_TRY_AGAIN_MINUTES have passed, so
 * a run cannot ask about the same review over and over while the model is not answering.
 */
export async function reviewsWaitingOf(writerId: string, limit: number): Promise<string[]> {
  const rows = await getDatabase()
    .select({ id: logs.id })
    .from(logs)
    .leftJoin(reviewChecks, eq(reviewChecks.logId, logs.id))
    .where(and(eq(logs.userId, writerId), IS_WAITING, sql`not ${TRIED_JUST_NOW}`))
    .orderBy(sql`${reviewChecks.checkedAt} asc nulls first`, asc(logs.createdAt), asc(logs.id))
    .limit(limit);
  return rows.map((row) => row.id);
}

const moment = (column: typeof reviewChecks.checkedAt) => sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const howMany = (which: ReturnType<typeof sql>) => sql<number>`count(*) filter (where ${which})`.mapWith(Number);

/** How the checks stand, across every row, and how many public reviews are still waiting. */
export async function checkCounts(): Promise<ReviewCheckCounts> {
  const [counts] = await getDatabase()
    .select({
      checked: howMany(sql`${reviewChecks.status} = 'checked'`),
      notChecked: howMany(sql`${reviewChecks.status} = 'not-checked'`),
      passes: howMany(sql`${reviewChecks.passes}`),
      aboutFilm: howMany(sql`${reviewChecks.aboutFilm}`),
      reaction: howMany(sql`${reviewChecks.reaction}`),
      specific: howMany(sql`${reviewChecks.specific}`),
      notWatched: howMany(sql`${reviewChecks.notWatched}`),
    })
    .from(reviewChecks);
  const reasons = await getDatabase()
    .select({ reason: reviewChecks.notCheckedReason, count: sql<number>`count(*)`.mapWith(Number) })
    .from(reviewChecks)
    .where(eq(reviewChecks.status, "not-checked"))
    .groupBy(reviewChecks.notCheckedReason);
  const [{ waiting }] = await getDatabase()
    .select({ waiting: sql<number>`count(*)`.mapWith(Number) })
    .from(logs)
    .leftJoin(reviewChecks, eq(reviewChecks.logId, logs.id))
    .where(IS_WAITING);
  return { ...counts, notCheckedBy: Object.fromEntries(reasons.map(({ reason, count }) => [reason ?? "unknown", count])), waiting };
}

/**
 * The newest checks, ADMIN_REVIEW_CHECKS_PAGE_SIZE at most, each with the review it is about.
 *
 * An admin reads a review's words and the quotes from it only while anyone could read the review. Words that
 * became private, were removed or were cleared since the check are not given out, and neither are their quotes:
 * the row is named with its answers and no words. (The save that hides a review deletes its row, so this is
 * the second lock and not the first.)
 */
export async function recentChecks(): Promise<{ checks: AdminReviewCheck[]; more: boolean }> {
  const rows = await getDatabase()
    .select({
      check: reviewChecks,
      checkedAt: moment(reviewChecks.checkedAt),
      current: IS_CURRENT,
      isPublic: REVIEW_IS_PUBLIC,
      text: logs.review,
      writerId: logs.userId,
      writerUsername: profiles.username,
      filmTitle: films.title,
      filmYear: films.year,
    })
    .from(reviewChecks)
    .innerJoin(logs, eq(logs.id, reviewChecks.logId))
    .innerJoin(films, eq(films.id, logs.filmId))
    .leftJoin(profiles, eq(profiles.id, logs.userId))
    .orderBy(desc(reviewChecks.checkedAt), asc(reviewChecks.logId))
    // One more than a page holds. It says whether there are more, and is not given out.
    .limit(ADMIN_REVIEW_CHECKS_PAGE_SIZE + 1);

  return {
    checks: rows.slice(0, ADMIN_REVIEW_CHECKS_PAGE_SIZE).map(({ check, ...row }) => {
      const answer = (present: boolean | null, quote: string | null) => ({ present: present === true, quote: row.isPublic ? quote : null });
      return {
        logId: check.logId,
        checkedAt: row.checkedAt,
        promptVersion: check.promptVersion,
        model: check.model,
        current: row.current,
        film: { title: row.filmTitle, year: row.filmYear },
        writer: { id: row.writerId, username: row.writerUsername },
        text: row.isPublic ? row.text : null,
        status: check.status === "checked" ? "checked" : "not-checked",
        notCheckedReason: check.notCheckedReason,
        answers:
          check.status === "checked"
            ? {
                aboutFilm: answer(check.aboutFilm, check.aboutFilmQuote),
                reaction: answer(check.reaction, check.reactionQuote),
                specific: answer(check.specific, check.specificQuote),
                notWatched: answer(check.notWatched, check.notWatchedQuote),
                passes: check.passes === true,
              }
            : null,
        tokens: check.inputTokens === null || check.outputTokens === null ? null : { input: check.inputTokens, output: check.outputTokens },
      };
    }),
    more: rows.length > ADMIN_REVIEW_CHECKS_PAGE_SIZE,
  };
}
