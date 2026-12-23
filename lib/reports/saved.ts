import "server-only";
import { createHash } from "node:crypto";
import { and, count, eq, sql } from "drizzle-orm";
import { REPORTS_OPEN_MAX } from "@/lib/config";
import { getDatabase, type Transaction } from "@/lib/db";
import { logs, profiles, reports } from "@/lib/db/schema";
import { ensureProfileRow } from "@/lib/profile/saved";
import type { MyReport, NewReport } from "./wire";

// Reports in the database, as the person who makes them writes them. What an admin reads and does is in lib/admin.
//
// THE RULE THIS FILE KEEPS: a report never tells the person who makes it whether its target exists. A review
// that was never written, one that is private or removed, a person who blocked the reporter and a username nobody
// has are all saved and answered exactly like a report on something the reporter can see. There is one path
// through saveReport, and it never asks whether the reporter may read the target. An admin sorts out the rest.
//
// The only thing looked up is whose the target is, to refuse a report on yourself. That tells a person nothing
// they do not know: it is their own review, or their own username.
//
// They throw when the database cannot be reached. The caller decides what the person is told.

/**
 * THE ONLY COLUMNS OF A REPORT ITS MAKER GETS BACK. No target_id: for a person it is their account's id, which no
 * other answer gives out, and leaving it out for both kinds keeps the two answers one shape.
 */
const MY_REPORT_COLUMNS = {
  id: reports.id,
  targetType: reports.targetType,
  reason: reports.reason,
  status: reports.status,
  // As the screens read a moment: "2026-12-22T19:30:00.000Z".
  createdAt: sql<string>`to_char(${reports.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
};

export type SavedReport = {
  report: MyReport;
  /** False when this person already had an open report on the same target. That one is given back, unchanged. */
  made: boolean;
};

/**
 * Saves a report by `reporterId`, the id requireUser() gave.
 *
 * - "own" when the target is the reporter, or a log of theirs. Nothing is saved.
 * - "full" when they have REPORTS_OPEN_MAX open reports already. Nothing is saved.
 * - Otherwise the report as saved. A second report on the same target while the first is open saves nothing new
 *   and gives the first one back.
 */
export async function saveReport(reporterId: string, report: NewReport): Promise<SavedReport | "own" | "full"> {
  return getDatabase().transaction(async (transaction) => {
    // A report points at its maker's profile, so the row must be there. Holding it makes two requests from one
    // person take turns, so the two checks below cannot both pass for the same report.
    await ensureProfileRow(reporterId, transaction);
    await transaction.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, reporterId)).for("no key update");

    const target = await targetOf(transaction, report.target);
    if (target.ownerId === reporterId) return "own";

    const sameTarget = and(eq(reports.reporterId, reporterId), eq(reports.targetType, report.target.type), eq(reports.targetId, target.id));
    const [open] = await transaction.select(MY_REPORT_COLUMNS).from(reports).where(and(sameTarget, eq(reports.status, "open")));
    if (open) return { report: toMyReport(open), made: false };

    const [{ openReports }] = await transaction
      .select({ openReports: count() })
      .from(reports)
      .where(and(eq(reports.reporterId, reporterId), eq(reports.status, "open")));
    if (openReports >= REPORTS_OPEN_MAX) return "full";

    const [saved] = await transaction
      .insert(reports)
      // Each column is named, because Drizzle quietly leaves out a key that has no column.
      .values({ reporterId, targetType: report.target.type, targetId: target.id, reason: report.reason, status: "open" })
      .returning(MY_REPORT_COLUMNS);
    return { report: toMyReport(saved), made: true };
  });
}

function toMyReport(row: { id: string; targetType: string; reason: string; status: string; createdAt: string }): MyReport {
  return { ...row, targetType: row.targetType === "person" ? "person" : "review", status: row.status === "closed" ? "closed" : "open" };
}

/** What a report points at: the id kept in target_id, and whose it is when it is anyone's. */
type Target = { id: string; ownerId: string | null };

/**
 * Finds the row a report is about. A review is the log with that id, and the id is kept whether or not there is
 * such a log. A person is the profile with that username. A username nobody has still gets an id, made from the
 * name (idForNobody), so that the report is saved, counted and found again like any other.
 */
async function targetOf(transaction: Transaction, target: NewReport["target"]): Promise<Target> {
  if (target.type === "review") {
    const [log] = await transaction.select({ userId: logs.userId }).from(logs).where(eq(logs.id, target.id));
    return { id: target.id, ownerId: log?.userId ?? null };
  }
  const [person] = await transaction.select({ id: profiles.id }).from(profiles).where(sql`lower(${profiles.username}) = ${target.username}`);
  return person ? { id: person.id, ownerId: person.id } : { id: idForNobody(target.username), ownerId: null };
}

/**
 * The id a report keeps for a username nobody has: always the same one for the same name, and no account's.
 * It is the start of the name's SHA-256, written as a uuid. A person who takes the name later gets an id of
 * their own, so an old report on the empty name never points at them.
 */
export function idForNobody(username: string): string {
  const hex = createHash("sha256").update(`report on nobody: ${username}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
