import type { Account, AccountStore } from "@/lib/account-store";
import { createKeptForPerson } from "@/lib/kept-for-person";
import type { Reader } from "@/lib/logs/reader";
import type { OtherTabs } from "@/lib/other-tabs";
import { createPersonStore, type PersonStore } from "@/lib/person-store";
import { billsAccount } from "./account";
import { parseBills, type DoubleBill } from "./model";

/**
 * Where a person's double bills are kept: all of them together, in order.
 *
 * THIS IS THE SEAM for double bills. Every screen that shows or changes the person's own bills goes through the
 * store at the end of this file. The server says where they are kept (lib/kept-for-person.ts): in the person's
 * account, so they are on every device, or in this browser on a copy of the site with no database.
 */
export type DoubleBillsStore = AccountStore<DoubleBill[]>;

/** Where a browser keeps them. The key carries a version, and the person's id after it. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const DOUBLE_BILLS_KEY = "double-bills:v1";

/** The bills before anything is known: on the server, and for a person who has made none. */
export const NO_BILLS: DoubleBill[] = [];

/** The name the tabs of this site tell each other about a save on. */
const CHANNEL = "my-double-bills";

/** A store that keeps the bills in this browser, by person. Everything read back is checked (see parseBills). `hasSignIn` and `reader` are passed in by tests. */
export function createDoubleBillsStore(hasSignIn?: boolean, reader?: Reader | null): PersonStore<DoubleBill[]> {
  return createPersonStore(DOUBLE_BILLS_KEY, parseBills, NO_BILLS, hasSignIn, reader);
}

/**
 * The person's own double bills, wherever they are kept. A change shows at once and is sent after
 * (lib/double-bills/account.ts). When the account does not take it, the bills go back to what is saved.
 * Everything but `account` is passed in by tests.
 */
export function createMyDoubleBills(account: Account<DoubleBill[]> = billsAccount(), hasSignIn?: boolean, reader?: Reader | null, tabs?: OtherTabs): DoubleBillsStore {
  return createKeptForPerson({ key: DOUBLE_BILLS_KEY, parse: parseBills, empty: NO_BILLS, account, channel: CHANNEL, hasSignIn, reader, tabs });
}

/** The store every screen uses. */
export const doubleBillsStore: DoubleBillsStore = createMyDoubleBills();
