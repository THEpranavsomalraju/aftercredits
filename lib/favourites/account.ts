import type { Account, AccountValue, Sent } from "@/lib/account-store";
import { ask, NO_ANSWER, refusal, type Answer } from "@/lib/api/ask";
import { SIGNED_IN_AS_SOMEONE_ELSE } from "@/lib/api/signed-in-as";
import type { Favourite } from "./model";
import { favouritesAnswerSchema, savedFavouritesAnswerSchema } from "./wire";

// The browser's side of the routes under /api/v1/me/favourites: how the store in lib/favourites/store.ts reads and
// writes favourites that are kept in the person's account. Nothing here keeps anything, and nothing here touches
// what this browser stored before: that may be another person's.

const FAVOURITES_ROUTE = "/api/v1/me/favourites";

/** The account knows a film only by its TMDB id. A made-up film on a copy with no TMDB token has none. */
export const CANNOT_KEEP_FAVOURITE = "That film can’t be kept in your account.";

/** The line for films that did not load from TMDB in time. They may the next time. */
export const FAVOURITE_DID_NOT_LOAD = "A film didn’t load, so it wasn’t added. Try again.";

/** The line for films TMDB does not have. Sending them again cannot help. */
export const FAVOURITE_NOT_FOUND = "A film wasn’t found, so it wasn’t added.";

/** A refusal, as the store is told of it. Signed out, or signed in as another person, is "someone else". */
function refused(answer: Answer): Sent<Favourite[]> {
  if (!answer.answered) return { ok: false, reason: NO_ANSWER };
  const reason = answer.ok ? null : refusal(answer.body);
  const someoneElse = answer.status === 401 || (answer.status === 409 && reason === SIGNED_IN_AS_SOMEONE_ELSE);
  return { ok: false, reason: reason ?? NO_ANSWER, ...(someoneElse && { someoneElse }) };
}

/** The account's side of favourites, through this site's own routes. */
export const favouritesAccount: Account<Favourite[]> = {
  async load(): Promise<AccountValue<Favourite[]>> {
    const answer = await ask("GET", FAVOURITES_ROUTE);
    if (!answer.answered || !answer.ok) return "failed";
    const kept = favouritesAnswerSchema.safeParse(answer.body);
    if (!kept.success) return "failed";
    if (kept.data.keptIn === "browser") return { keptIn: "browser" };
    return { keptIn: "account", person: kept.data.person, value: kept.data.favourites };
  },

  /**
   * A film added, a film removed and a new order are all one PUT that carries the whole row, in order. It says
   * what the favourites should be, not what to add, so it is safe to send twice.
   */
  async send(person, _before, after): Promise<Sent<Favourite[]>> {
    const films = after.map((film) => film.tmdbId);
    // Nothing is sent when one film cannot be: the row on screen goes back to what is saved.
    if (!films.every((tmdbId) => tmdbId !== undefined)) return { ok: false, reason: CANNOT_KEEP_FAVOURITE };

    const answer = await ask("PUT", FAVOURITES_ROUTE, { person, body: { films }, outlivesPage: true });
    const saved = answer.answered && answer.ok ? savedFavouritesAnswerSchema.safeParse(answer.body) : null;
    if (!saved?.success) return refused(answer);
    if (saved.data.notSaved.length === 0) return { ok: true, value: saved.data.favourites };
    // The rest was saved. The store reads the account again, so the row shows exactly what it holds.
    const didNotLoad = saved.data.notSaved.some((film) => film.reason === "film-unavailable");
    return { ok: false, reason: didNotLoad ? FAVOURITE_DID_NOT_LOAD : FAVOURITE_NOT_FOUND };
  },
};
