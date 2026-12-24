import type { Account, AccountStore } from "@/lib/account-store";
import { createKeptForPerson } from "@/lib/kept-for-person";
import type { Reader } from "@/lib/logs/reader";
import type { OtherTabs } from "@/lib/other-tabs";
import { createPersonStore, type PersonStore } from "@/lib/person-store";
import { favouritesAccount } from "./account";
import { parseFavourites, type Favourite } from "./model";

/**
 * Where a person's favourites are kept: all of them together, in order.
 *
 * THIS IS THE SEAM for favourites. Every screen that shows or changes the person's own favourites goes through the
 * store at the end of this file. The server says where they are kept (lib/kept-for-person.ts): in the person's
 * account, so they are on every device and on their profile for other people, or in this browser on a copy of the
 * site with no database.
 */
export type FavouritesStore = AccountStore<Favourite[]>;

/** Where a browser keeps them. The key carries a version, and the person's id after it. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const FAVOURITES_KEY = "favourites:v1";

/** The favourites before anything is known: on the server, and for a person who has chosen none. */
export const NO_FAVOURITES: Favourite[] = [];

/** The name the tabs of this site tell each other about a save on. */
const CHANNEL = "my-favourites";

/** A store that keeps the favourites in this browser, by person. Everything read back is checked (see parseFavourites). `hasSignIn` and `reader` are passed in by tests. */
export function createFavouritesStore(hasSignIn?: boolean, reader?: Reader | null): PersonStore<Favourite[]> {
  return createPersonStore(FAVOURITES_KEY, parseFavourites, NO_FAVOURITES, hasSignIn, reader);
}

/**
 * The person's own favourites, wherever they are kept. A film added, removed or moved shows at once and is sent
 * after (lib/favourites/account.ts). When the account does not take it, the row goes back to what is saved.
 * Everything but `account` is passed in by tests.
 */
export function createMyFavourites(account: Account<Favourite[]> = favouritesAccount, hasSignIn?: boolean, reader?: Reader | null, tabs?: OtherTabs): FavouritesStore {
  return createKeptForPerson({ key: FAVOURITES_KEY, parse: parseFavourites, empty: NO_FAVOURITES, account, channel: CHANNEL, hasSignIn, reader, tabs });
}

/** The store every screen uses. */
export const favouritesStore: FavouritesStore = createMyFavourites();
