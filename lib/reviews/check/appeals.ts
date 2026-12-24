import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { ADMIN_REVIEW_APPEALS_PAGE_SIZE } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { films, logs, profiles, reviewAppeals, reviewChecks, reviewWatched } from "@/lib/db/schema";
import { filmIdForTmdb } from "@/lib/logs/mine";
import { REVIEW_IS_PUBLIC } from "@/lib/logs/saved";
import { HASH_NOW } from "./standing";
import type { AdminReviewAppeal, AppealRuledAnswer, AppealRuling, OverturnedCase } from "./wire";

// Appeals as the admins read and decide them (#44): a writer pressed "This is a review" on a text the check put
// in Thoughts, and a person decides.
//
// Nothing here checks who is asking: every route and page that calls these has requireAdmin() as its first line.
//
// An admin reads a review's words and the quotes from it only while anyone could read the review, and only while
// the appeal is about the words as they are now. An appeal about words that were edited, made private or removed
// since is not listed and cannot be ruled on: the writer may appeal the new words.
//
// They throw when the database cannot be reached. The caller decides what happens then.

const moment = (column: typeof reviewAppeals.askedAt | typeof reviewAppeals.decidedAt) =>
  sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** True for an appeal a person can still read and decide: about the words as they are now, of a review anyone may read. */
const ABOUT_THESE_WORDS = sql<boolean>`(${reviewAppeals.textHash} = ${HASH_NOW} and ${REVIEW_IS_PUBLIC})`;

/** The open appeals, the oldest first, ADMIN_REVIEW_APPEALS_PAGE_SIZE at most, each with its review and what the check found in it. */
export async function openAppeals(): Promise<{ appeals: AdminReviewAppeal[]; more: boolean }> {
  const rows = await getDatabase()
    .select({
      logId: reviewAppeals.logId,
      askedAt: moment(reviewAppeals.askedAt),
      tmdbId: films.tmdbId,
      filmTitle: films.title,
      filmYear: films.year,
      username: profiles.username,
      text: logs.review,
      film: reviewChecks.aboutFilmQuote,
      reaction: reviewChecks.reactionQuote,
      specific: reviewChecks.specificQuote,
    })
    .from(reviewAppeals)
    .innerJoin(logs, eq(logs.id, reviewAppeals.logId))
    .innerJoin(films, eq(films.id, logs.filmId))
    .leftJoin(profiles, eq(profiles.id, logs.userId))
    // The answers the appeal is about. They are missing only if a new check of the same words could not be made.
    .leftJoin(reviewChecks, and(eq(reviewChecks.logId, logs.id), eq(reviewChecks.textHash, HASH_NOW), eq(reviewChecks.status, "checked")))
    .where(and(eq(reviewAppeals.status, "open"), ABOUT_THESE_WORDS))
    .orderBy(asc(reviewAppeals.askedAt), asc(reviewAppeals.logId))
    // One more than a page holds. It says whether there are more, and is not given out.
    .limit(ADMIN_REVIEW_APPEALS_PAGE_SIZE + 1);

  return {
    appeals: rows.slice(0, ADMIN_REVIEW_APPEALS_PAGE_SIZE).map((row) => ({
      logId: row.logId,
      askedAt: row.askedAt,
      film: { id: row.tmdbId === null ? null : filmIdForTmdb(row.tmdbId), title: row.filmTitle, year: row.filmYear },
      writer: { username: row.username },
      text: row.text,
      found: { film: row.film, reaction: row.reaction, specific: row.specific },
    })),
    more: rows.length > ADMIN_REVIEW_APPEALS_PAGE_SIZE,
  };
}

/**
 * A person's decision on one open appeal, and the appeal as saved. "moved": the text sits in Reviews from now on,
 * whatever the check says or comes to say, until its words change (SITS_IN_THOUGHTS in ./standing.ts). "kept":
 * it stays in Thoughts. Null when there is no open appeal about the log's words as they are now.
 */
export async function ruleOnAppeal(logId: string, ruling: AppealRuling): Promise<AppealRuledAnswer["appeal"] | null> {
  const [saved] = await getDatabase()
    .update(reviewAppeals)
    .set({ status: ruling, decidedAt: sql`now()` })
    .where(
      and(
        eq(reviewAppeals.logId, logId),
        eq(reviewAppeals.status, "open"),
        sql`exists (select 1 from ${logs} where ${logs.id} = ${reviewAppeals.logId} and ${ABOUT_THESE_WORDS})`,
      ),
    )
    .returning({ logId: reviewAppeals.logId, status: reviewAppeals.status, decidedAt: moment(reviewAppeals.decidedAt) });
  return saved ? { logId: saved.logId, status: ruling, decidedAt: saved.decidedAt } : null;
}

/**
 * Every ruling that overturned the check, as test cases in the shape of scripts/review-check/reviews.json: the
 * check said Thoughts and a person said it is a review. A changed prompt must get each of these right before it
 * is released.
 *
 * Only rulings whose words are still there to read: a review edited, made private or removed since is left out,
 * because its words are not kept anywhere else. THESE ARE REAL PEOPLE'S WORDS. Never commit them.
 */
export async function overturnedCases(): Promise<OverturnedCase[]> {
  const rows = await getDatabase()
    .select({
      logId: reviewAppeals.logId,
      title: films.title,
      year: films.year,
      text: logs.review,
      // What the check read, unless the writer said otherwise. Nobody ruled on this one, so it is the best label there is.
      notWatched: sql<boolean>`coalesce(${reviewChecks.notWatched}, false) and ${reviewWatched.logId} is null`,
    })
    .from(reviewAppeals)
    .innerJoin(logs, eq(logs.id, reviewAppeals.logId))
    .innerJoin(films, eq(films.id, logs.filmId))
    .leftJoin(reviewChecks, and(eq(reviewChecks.logId, logs.id), eq(reviewChecks.textHash, HASH_NOW)))
    .leftJoin(reviewWatched, and(eq(reviewWatched.logId, logs.id), eq(reviewWatched.textHash, HASH_NOW)))
    .where(and(eq(reviewAppeals.status, "moved"), ABOUT_THESE_WORDS))
    .orderBy(asc(reviewAppeals.decidedAt), asc(reviewAppeals.logId));

  return rows.map((row) => ({
    id: `overturned-${row.logId}`,
    category: "overturned",
    film: row.title,
    year: row.year,
    text: row.text,
    labels: { film: true, reaction: true, specific: true, not_watched: row.notWatched },
  }));
}
