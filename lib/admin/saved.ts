import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { ADMIN_REPORTS_PAGE_SIZE } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { logs, profiles, reports } from "@/lib/db/schema";
import type { AdminReport, ReportOutcome } from "./wire";

// What an admin reads and changes in the database. Nothing here checks who is asking: every caller has
// requireAdmin() (lib/admin/session.ts) as its first line.
//
// They throw when the database cannot be reached. The caller decides what the admin is told.

/** A moment as the screens read it: "2026-12-22T19:30:00.000Z". */
const moment = (column: typeof reports.createdAt | typeof logs.reviewRemovedAt) =>
  sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/**
 * The oldest open reports, ADMIN_REPORTS_PAGE_SIZE at most, each with what it is about. Closing reports brings
 * the next ones up, so there is no second page to ask for.
 *
 * An admin reads the words of a reported review when anyone could, and when an admin removed it. Words their
 * writer keeps private are never read here: that report names the log and its writer, and says the words are
 * private. A log whose words were cleared is named the same way, because its writer can write them back.
 */
export async function openReports(): Promise<{ reports: AdminReport[]; more: boolean }> {
  const reporter = alias(profiles, "reporter");
  const writer = alias(profiles, "writer");
  const person = alias(profiles, "person");

  const rows = await getDatabase()
    .select({
      id: reports.id,
      reporterId: reports.reporterId,
      reporterUsername: reporter.username,
      targetType: reports.targetType,
      targetId: reports.targetId,
      reason: reports.reason,
      createdAt: moment(reports.createdAt),
      writerId: logs.userId,
      writerUsername: writer.username,
      review: logs.review,
      reviewIsPrivate: sql<boolean | null>`${logs.onlyMe} or ${logs.reviewPrivate}`,
      reviewRemovedAt: logs.reviewRemovedAt,
      personId: person.id,
      personUsername: person.username,
      personDisplayName: person.displayName,
    })
    .from(reports)
    .leftJoin(reporter, eq(reporter.id, reports.reporterId))
    .leftJoin(logs, and(eq(reports.targetType, "review"), eq(logs.id, reports.targetId)))
    .leftJoin(writer, eq(writer.id, logs.userId))
    .leftJoin(person, and(eq(reports.targetType, "person"), eq(person.id, reports.targetId)))
    .where(eq(reports.status, "open"))
    .orderBy(reports.createdAt, reports.id)
    // One more than a page holds. It says whether there are more, and is not given out.
    .limit(ADMIN_REPORTS_PAGE_SIZE + 1);

  return {
    reports: rows.slice(0, ADMIN_REPORTS_PAGE_SIZE).map((row) => ({
      id: row.id,
      reporter: row.reporterId === null ? null : { id: row.reporterId, username: row.reporterUsername },
      reason: row.reason,
      createdAt: row.createdAt,
      target:
        row.targetType === "person"
          ? {
              type: "person",
              id: row.targetId,
              person: row.personId === null ? null : { username: row.personUsername, displayName: row.personDisplayName },
            }
          : {
              type: "review",
              id: row.targetId,
              review:
                row.writerId === null || row.review === null
                  ? null
                  : {
                      writer: { id: row.writerId, username: row.writerUsername },
                      words: row.review === "" ? "gone" : row.reviewIsPrivate ? "private" : "shown",
                      text: row.review === "" || row.reviewIsPrivate ? null : row.review,
                      removed: row.reviewRemovedAt !== null,
                    },
            },
    })),
    more: rows.length > ADMIN_REPORTS_PAGE_SIZE,
  };
}

export type RemovedReview = {
  review: { id: string; removedAt: string };
  /** False when the review had been removed before. The moment it was first removed is kept. */
  made: boolean;
};

/**
 * Takes a review's words down: sets review_removed_at on its log, which is what REVIEW_IS_PUBLIC in
 * lib/logs/saved.ts reads, so from the next request nobody but the writer gets the words. Null when there is
 * no log with that id.
 *
 * The mark is on the log, not on the words it has today. So private words can be removed, and so can a log
 * whose words were cleared: a writer cannot make a reported review private or empty until the report is
 * closed and then put it back, because nothing a writer can change takes the mark off.
 *
 * ONLY THE WORDS. The log, its rating and its place in the film's Everyone score stay exactly as they were:
 * the score is built from ratings and never reads a review (lib/scores/measures.ts).
 */
export async function removeReview(reviewId: string): Promise<RemovedReview | null> {
  const removed = { id: logs.id, removedAt: moment(logs.reviewRemovedAt) };

  const [now] = await getDatabase()
    .update(logs)
    .set({ reviewRemovedAt: sql`now()` })
    .where(and(eq(logs.id, reviewId), isNull(logs.reviewRemovedAt)))
    .returning(removed);
  if (now) return { review: now, made: true };

  const [before] = await getDatabase().select(removed).from(logs).where(eq(logs.id, reviewId));
  return before ? { review: before, made: false } : null;
}

export type ClosedReport = {
  /** The report as the database now holds it. */
  report: { id: string; status: string };
  /** False when the report was closed before. */
  made: boolean;
};

/**
 * Closes an open report. Null when there is no report with that id.
 *
 * "not-removed" when the outcome says the review was removed and it was not: the report is not on a review, or
 * that log has no review_removed_at. Nothing is saved. The check is part of the statement that closes, so the
 * two cannot disagree.
 */
export async function closeReport(reportId: string, outcome: ReportOutcome): Promise<ClosedReport | "not-removed" | null> {
  const saved = { id: reports.id, status: reports.status };
  const reviewWasRemoved = sql`(${reports.targetType} = 'review' and exists (
    select 1 from ${logs} where ${logs.id} = ${reports.targetId} and ${logs.reviewRemovedAt} is not null
  ))`;

  const [now] = await getDatabase()
    .update(reports)
    .set({ status: "closed" })
    .where(and(eq(reports.id, reportId), eq(reports.status, "open"), outcome === "review-removed" ? reviewWasRemoved : undefined))
    .returning(saved);
  if (now) return { report: now, made: true };

  const [before] = await getDatabase().select(saved).from(reports).where(eq(reports.id, reportId));
  if (!before) return null;
  return before.status === "open" ? "not-removed" : { report: before, made: false };
}
