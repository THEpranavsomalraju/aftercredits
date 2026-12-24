import { createAccountOrBrowserStore, type Account, type AccountStore } from "@/lib/account-store";
import { signedInReader, type Reader } from "@/lib/logs/reader";
import { otherTabs, type OtherTabs } from "@/lib/other-tabs";
import { createPersonStore } from "@/lib/person-store";
import { supabaseConfigured } from "@/lib/supabase/env";

type Parts<Value> = {
  /** Where the browser keeps the value, on a copy of the site where the account does not. `parse` and `empty` are as for createBrowserStore. */
  key: string;
  parse: (text: string) => Value;
  empty: Value;
  /** The account's side: this site's own routes. */
  account: Account<Value>;
  /** The name the tabs of this site tell each other about a save on. */
  channel: string;
  /** The rest is passed in by tests. */
  hasSignIn?: boolean;
  reader?: Reader | null;
  tabs?: OtherTabs;
};

/**
 * A store for something a person keeps that the account holds wherever there is a database: their favourites,
 * their double bills, their record. The server says where it is kept (lib/account-store.ts).
 *
 * On a copy of the site with no database the browser keeps it, under the id of whoever is signed in
 * (lib/person-store.ts), exactly as it did before the account kept it. With no sign-in keys there is nobody to
 * tell apart, and it is under the plain key.
 *
 * WHERE THE ACCOUNT KEEPS IT, NOTHING THIS BROWSER KEPT IS OPENED: not under the plain key, not under this
 * person's id and not under another's. It is not shown, copied or deleted. It may be another person's.
 */
export function createKeptForPerson<Value>({
  key,
  parse,
  empty,
  account,
  channel,
  hasSignIn = supabaseConfigured,
  reader = hasSignIn ? signedInReader() : null,
  tabs = otherTabs(channel),
}: Parts<Value>): AccountStore<Value> {
  // Making it reads nothing. It is read only once the server has said the browser keeps the value.
  const inBrowser = createPersonStore(key, parse, empty, hasSignIn, reader);
  const store = createAccountOrBrowserStore({ hasSignIn, account, browser: () => inBrowser, empty, tabs, reader });

  return {
    ...store,
    // The browser's own copy is kept by person, and is not read until it is known who that is.
    isReady: () => store.isReady() && (store.keptIn() !== "browser" || inBrowser.isReady()),
    ready: () => store.ready().then(() => (store.keptIn() === "browser" ? inBrowser.ready() : undefined)),
  };
}
