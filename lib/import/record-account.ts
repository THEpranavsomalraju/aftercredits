import { ask } from "@/lib/api/ask";
import { importsAnswerSchema, keptImportAnswerSchema } from "./record-wire";
import type { ImportRecord } from "./trail";

// The browser's side of the routes under /api/v1/me/imports: what each import added besides its logs, as the
// person's account keeps it (#358). The browser that runs an import sends its record there, and any browser the
// person signs in on reads it to undo that import whole.

const IMPORTS_ROUTE = "/api/v1/me/imports";
const recordRoute = (importId: string) => `${IMPORTS_ROUTE}/${encodeURIComponent(importId)}/record`;

/**
 * What the account says of one import.
 * - A record: the whole of what the import added.
 * - "none": the account has no record of it. The import was made before records were kept, has been undone, or
 *   is not this person's.
 * - "failed": the account did not answer, so nothing is known.
 */
export type AccountRecord = ImportRecord | "none" | "failed";

/** The account's records of imports, as the import's stores reach them. */
export type ImportRecords = {
  /** The records as they were last read: those of the person's newest imports. None before the first read. */
  read: () => ImportRecord[];
  /** Whose records those are, as the server named them. Null before the first read. */
  person: () => string | null;
  /** True once they have been read, or could not be. Until then nothing is known of imports made elsewhere. */
  isRead: () => boolean;
  subscribe: (onChange: () => void) => () => void;
  /** Reads them from the account. False when the account did not answer. */
  load: () => Promise<boolean>;
  /** Asks the account for one import's record, by the import's id. */
  ask: (importId: string) => Promise<AccountRecord>;
  /** Keeps a record on its import, for `person`. False when the account did not take it. */
  keep: (person: string, record: ImportRecord) => Promise<boolean>;
  /** Forgets an import's record, once the import is undone. False when the account did not take that. */
  forget: (person: string, importId: string) => Promise<boolean>;
};

/** `records` with `record` in place of the one for the same import, or without that import when `record` is null. */
function withRecordOf(records: ImportRecord[], importId: string, record: ImportRecord | null): ImportRecord[] {
  const rest = records.filter((one) => one.importId !== importId);
  return record ? [...rest, record] : rest.length === records.length ? records : rest;
}

const NO_RECORDS: ImportRecord[] = [];

/**
 * The account's records through this site's own routes. What it read is kept in memory only, never in this
 * browser, with whose it is: a record is only ever used for the person the server said it belongs to.
 */
export function createImportRecords(): ImportRecords {
  let records = NO_RECORDS;
  let whose: string | null = null;
  let read = false;
  let loading: Promise<boolean> | null = null;
  const listeners = new Set<() => void>();
  const set = (next: ImportRecord[], person: string | null, isRead: boolean) => {
    if (next === records && person === whose && isRead === read) return;
    records = next;
    whose = person;
    read = isRead;
    for (const listener of listeners) listener();
  };

  return {
    read: () => records,
    person: () => whose,
    isRead: () => read,
    subscribe(onChange) {
      listeners.add(onChange);
      return () => void listeners.delete(onChange);
    },
    load() {
      // Several parts of one screen ask at once. They share the one request.
      loading ??= (async () => {
        const answer = await ask("GET", IMPORTS_ROUTE);
        const found = answer.answered && answer.ok ? importsAnswerSchema.safeParse(answer.body) : null;
        loading = null;
        if (!found?.success) {
          set(records, whose, true);
          return false;
        }
        if (found.data.keptIn === "account") set(found.data.records, found.data.person, true);
        else set(NO_RECORDS, null, true);
        return true;
      })();
      return loading;
    },
    async ask(importId) {
      const answer = await ask("GET", recordRoute(importId));
      if (!answer.answered) return "failed";
      // An import with no row at all has no record: one made where the account kept nothing of it.
      if (answer.status === 404) return "none";
      const found = answer.ok ? keptImportAnswerSchema.safeParse(answer.body) : null;
      if (!found?.success) return "failed";
      return found.data.import.record ?? "none";
    },
    async keep(person, record) {
      const answer = await ask("PUT", recordRoute(record.importId), { person, body: { record } });
      const kept = answer.answered && answer.ok ? keptImportAnswerSchema.safeParse(answer.body) : null;
      if (!kept?.success || kept.data.import.record === null) return false;
      if (person === whose) set(withRecordOf(records, record.importId, kept.data.import.record), whose, read);
      return true;
    },
    async forget(person, importId) {
      const answer = await ask("DELETE", recordRoute(importId), { person });
      // An import the account has no row for has no record to forget.
      const gone = answer.answered && (answer.status === 404 || (answer.ok && keptImportAnswerSchema.safeParse(answer.body).success));
      if (gone && person === whose) set(withRecordOf(records, importId, null), whose, read);
      return gone;
    },
  };
}

/** The records every screen uses. */
export const importRecords: ImportRecords = createImportRecords();
