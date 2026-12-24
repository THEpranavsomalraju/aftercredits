import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { ADMIN_FEEDBACK_PAGE_SIZE } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { feedback, profiles } from "@/lib/db/schema";
import { ensureProfileRow } from "@/lib/profile/saved";
import { FEEDBACK_KINDS, type AdminFeedback, type MyFeedback, type NewFeedback } from "./wire";

// Messages from "Report a problem" in the database (#283). They are kept here and nowhere else: nothing sends
// them on, and no screen but the admins' shows them.
//
// They throw when the database cannot be reached. The caller decides what the person is told.

/** The columns of a saved message. */
const COLUMNS = {
  id: feedback.id,
  kind: feedback.kind,
  message: feedback.message,
  page: feedback.page,
  // As the screens read a moment: "2026-12-22T19:30:00.000Z".
  createdAt: sql<string>`to_char(${feedback.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
};

type Row = { id: string; kind: string | null; message: string; page: string; createdAt: string };

function toMine(row: Row): MyFeedback {
  return { ...row, kind: FEEDBACK_KINDS.find((kind) => kind === row.kind) ?? null };
}

/** Saves a message from `userId`, the id requireUser() gave, and gives the row as saved. */
export async function saveFeedback(userId: string, sent: NewFeedback): Promise<MyFeedback> {
  return getDatabase().transaction(async (transaction) => {
    // A message points at its sender's profile, so the row must be there.
    await ensureProfileRow(userId, transaction);
    const [saved] = await transaction
      .insert(feedback)
      // Each column is named, because Drizzle quietly leaves out a key that has no column.
      .values({ userId, kind: sent.kind, message: sent.message, page: sent.page })
      .returning(COLUMNS);
    return toMine(saved);
  });
}

/**
 * One page of everything sent, the newest first, for the admins' screen. Pages count from 1.
 * Nothing here checks who is asking: the page that calls it has requireAdmin() as its first line.
 */
export async function feedbackPage(page: number): Promise<{ messages: AdminFeedback[]; more: boolean }> {
  const rows = await getDatabase()
    .select({ ...COLUMNS, username: profiles.username })
    .from(feedback)
    .leftJoin(profiles, eq(profiles.id, feedback.userId))
    .orderBy(desc(feedback.createdAt), feedback.id)
    // One more than a page holds. It says whether there are more, and is not given out.
    .limit(ADMIN_FEEDBACK_PAGE_SIZE + 1)
    .offset((page - 1) * ADMIN_FEEDBACK_PAGE_SIZE);

  return {
    messages: rows.slice(0, ADMIN_FEEDBACK_PAGE_SIZE).map(({ username, ...row }) => ({ ...toMine(row), username })),
    more: rows.length > ADMIN_FEEDBACK_PAGE_SIZE,
  };
}
