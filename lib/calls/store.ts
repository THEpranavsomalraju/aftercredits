import type { Account, AccountStore } from "@/lib/account-store";
import { createKeptForPerson } from "@/lib/kept-for-person";
import type { Reader } from "@/lib/logs/reader";
import type { OtherTabs } from "@/lib/other-tabs";
import { createPersonStore, type PersonStore } from "@/lib/person-store";
import { recordAccount } from "./account";
import { NO_ENTRIES, parseRecord, type Entry } from "./model";

/**
 * Where a person's record is kept: their own calls, and the site's guesses, beside what they gave.
 *
 * THIS IS THE SEAM for the record, as lib/logs/store.ts is for logs: every screen that shows or changes it goes
 * through the store at the end of this file, and nothing else knows where it is. The server says where it is kept
 * (lib/kept-for-person.ts): in the person's account, so it is on every device, or in this browser on a copy of
 * the site with no database. Either way only the person themself ever sees it.
 */
export type RecordStore = AccountStore<Entry[]>;

/** Where a browser keeps it. The key carries a version, and the person's id after it. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const RECORD_KEY = "record:v1";

/** The name the tabs of this site tell each other about a save on. */
const CHANNEL = "my-record";

/** A store that keeps the record in this browser, by person. Everything read back is checked (see parseRecord). `hasSignIn` and `reader` are passed in by tests. */
export function createRecordStore(hasSignIn?: boolean, reader?: Reader | null): PersonStore<Entry[]> {
  return createPersonStore(RECORD_KEY, parseRecord, NO_ENTRIES, hasSignIn, reader);
}

/**
 * The person's own record, wherever it is kept. A call shows at once and is sent after (lib/calls/account.ts).
 * When the account does not take it, the record goes back to what is saved. Everything but `account` is passed in by tests.
 */
export function createMyRecord(account: Account<Entry[]> = recordAccount, hasSignIn?: boolean, reader?: Reader | null, tabs?: OtherTabs): RecordStore {
  return createKeptForPerson({ key: RECORD_KEY, parse: parseRecord, empty: NO_ENTRIES, account, channel: CHANNEL, hasSignIn, reader, tabs });
}

/** The store every screen uses. */
export const recordStore: RecordStore = createMyRecord();
