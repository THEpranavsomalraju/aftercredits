import "server-only";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { IMPORT_RECORD_MAX_BYTES, IMPORT_UNDO_MAX } from "@/lib/config";
import { getDatabase, isRefusedByCheck } from "@/lib/db";
import { imports } from "@/lib/db/schema";
import { ensureProfileRow } from "@/lib/profile/saved";
import type { KeptImport } from "./record-wire";
import { importRecordSchema, type ImportRecord } from "./trail";

// What an import added besides its logs, on the import's own row in `imports` (#358). Every function takes the
// person's id as requireUser() gave it, and puts it in the statement itself: another person's import is not
// found, exactly like one that does not exist.

/** The row as the routes answer with it. A stored record that no longer reads as one is no record. */
function toKept(row: { id: string; record: unknown }): KeptImport {
  const record = importRecordSchema.safeParse(row.record);
  return { id: row.id, record: record.success ? record.data : null };
}

/**
 * Keeps a record on the person's import, and gives the row back as it was saved. An import that has no row yet
 * gets one: an import that added no log has not been given one by its logs (saveBatch in lib/logs/saved.ts).
 * Null when the id is another person's import. "too-large" when the database's own limit refused it
 * (imports_record_size, a copy of IMPORT_RECORD_MAX_BYTES).
 */
export async function keepImportRecord(userId: string, importId: string, record: ImportRecord): Promise<KeptImport | null | "too-large"> {
  try {
    return await getDatabase().transaction(async (transaction) => {
      await ensureProfileRow(userId, transaction);
      const [saved] = await transaction
        .insert(imports)
        .values({ id: importId, userId, status: "done", record })
        // The row is there already when the import's logs got there first, or when the record is sent again.
        // Someone else's row with this id is not touched, and nothing comes back.
        .onConflictDoUpdate({ target: imports.id, set: { record }, setWhere: eq(imports.userId, userId) })
        .returning({ id: imports.id, record: imports.record });
      return saved ? toKept(saved) : null;
    });
  } catch (error) {
    if (isRefusedByCheck(error, "imports_record_size")) return "too-large";
    throw error;
  }
}

/** The person's import and its record. Null when they have no import with that id. */
export async function readImportRecord(userId: string, importId: string): Promise<KeptImport | null> {
  const [found] = await getDatabase()
    .select({ id: imports.id, record: imports.record })
    .from(imports)
    .where(and(eq(imports.id, importId), eq(imports.userId, userId)));
  return found ? toKept(found) : null;
}

/**
 * Forgets the record of the person's import, once it has been undone. The row stays: it is what says the person
 * has imported (lib/import/recorded.ts), and what the logs undo left behind still point at.
 * Null when they have no import with that id.
 */
export async function forgetImportRecord(userId: string, importId: string): Promise<KeptImport | null> {
  const [saved] = await getDatabase()
    .update(imports)
    .set({ record: null })
    .where(and(eq(imports.id, importId), eq(imports.userId, userId)))
    .returning({ id: imports.id, record: imports.record });
  return saved ? toKept(saved) : null;
}

/**
 * The records of the person's newest imports that have one, newest first: at most IMPORT_UNDO_MAX, and no more
 * of them than IMPORT_RECORD_MAX_BYTES together, so the answer is never larger than one record may be. The newest
 * is always among them. Undo asks for the one it needs by its id (readImportRecord), so one left out here is not lost.
 */
export async function listImportRecords(userId: string): Promise<ImportRecord[]> {
  const sizes = await getDatabase()
    .select({ id: imports.id, bytes: sql<number>`octet_length(${imports.record}::text)`.mapWith(Number) })
    .from(imports)
    .where(and(eq(imports.userId, userId), isNotNull(imports.record)))
    .orderBy(desc(imports.createdAt), desc(imports.id))
    .limit(IMPORT_UNDO_MAX);

  const ids: string[] = [];
  let bytes = 0;
  for (const one of sizes) {
    bytes += one.bytes;
    if (ids.length > 0 && bytes > IMPORT_RECORD_MAX_BYTES) break;
    ids.push(one.id);
  }
  if (ids.length === 0) return [];

  const rows = await getDatabase()
    .select({ id: imports.id, record: imports.record })
    .from(imports)
    .where(and(eq(imports.userId, userId), inArray(imports.id, ids)))
    .orderBy(desc(imports.createdAt), desc(imports.id));
  return rows.flatMap((row) => toKept(row).record ?? []);
}
