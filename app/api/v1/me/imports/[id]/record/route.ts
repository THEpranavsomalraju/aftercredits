import { check, CHECK_WHAT_YOU_SENT, refuse, refuseChangedAccount } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { IMPORT_RECORD_MAX_BYTES } from "@/lib/config";
import { answerWithImports, importNotFound, recordTooLarge } from "@/lib/import/record-answers";
import { forgetImportRecord, keepImportRecord, readImportRecord } from "@/lib/import/record-database";
import { importAddressSchema, keepRecordSchema, type KeptImportAnswer } from "@/lib/import/record-wire";
import { refuseOverLimit } from "@/lib/limits";

type Context = { params: Promise<{ id: string }> };

/**
 * What one of the signed-in person's imports added besides its logs, as the account has it: null for an import
 * made before records were kept, and for one that has been undone. Undo reads it before it removes anything.
 * An import that is someone else's is not found, like one that does not exist.
 */
export async function GET(_request: Request, { params }: Context) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  const address = check(importAddressSchema, await params);
  if (address instanceof Response) return address;

  return answerWithImports(async () => {
    const found = await readImportRecord(user.id, address.id);
    return found ? Response.json({ import: found } satisfies KeptImportAnswer) : importNotFound();
  });
}

/**
 * Keeps what one import added on the import's own row, in place of what was kept there before. The browser that
 * runs an import sends it before the import's first write, and again when the record changes (keepImport in
 * lib/import/use-import.ts). An import with no row yet gets one here, so an import that added no log has one too.
 */
export async function PUT(request: Request, { params }: Context) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("import-record-write", user.id);
  if (over) return over;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  const address = check(importAddressSchema, await params);
  if (address instanceof Response) return address;

  // Measured as it was sent, before any of it is read as JSON.
  if (Number(request.headers.get("Content-Length") ?? 0) > IMPORT_RECORD_MAX_BYTES) return recordTooLarge();
  const text = await request.text().catch(() => "");
  if (Buffer.byteLength(text) > IMPORT_RECORD_MAX_BYTES) return recordTooLarge();

  const body = check(keepRecordSchema, parsed(text));
  if (body instanceof Response) return body;
  // The record names its import, and it is kept on that import and no other.
  if (body.record.importId.toLowerCase() !== address.id) return refuse(400, CHECK_WHAT_YOU_SENT);

  return answerWithImports(async () => {
    const kept = await keepImportRecord(user.id, address.id, body.record);
    if (kept === "too-large") return recordTooLarge();
    return kept ? Response.json({ import: kept } satisfies KeptImportAnswer) : importNotFound();
  });
}

/** Forgets what one import added, once the import has been undone. The import's row stays, with no record. */
export async function DELETE(request: Request, { params }: Context) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("import-record-write", user.id);
  if (over) return over;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  const address = check(importAddressSchema, await params);
  if (address instanceof Response) return address;

  return answerWithImports(async () => {
    const forgotten = await forgetImportRecord(user.id, address.id);
    return forgotten ? Response.json({ import: forgotten } satisfies KeptImportAnswer) : importNotFound();
  });
}

/** The JSON in a body, or null when it is not JSON at all, which no schema here accepts. */
function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
