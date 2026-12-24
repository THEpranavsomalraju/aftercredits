import { z } from "zod";
import type { Account, AccountValue, Sent } from "@/lib/account-store";
import { ask, NO_ANSWER, refusal, type Answer } from "@/lib/api/ask";
import { SIGNED_IN_AS_SOMEONE_ELSE } from "@/lib/api/signed-in-as";
import { LOGGED_AT_EARLIEST } from "@/lib/config";
import type { DoubleBill, PairedFilm } from "./model";
import { billsAnswerSchema, savedBillsAnswerSchema } from "./wire";

// The browser's side of the routes under /api/v1/me/double-bills: how the store in lib/double-bills/store.ts reads
// and writes double bills that are kept in the person's account. Nothing here keeps anything, and nothing here
// touches what this browser stored before: that may be another person's.

const BILLS_ROUTE = "/api/v1/me/double-bills";

/** The account knows a film only by its TMDB id. A made-up film on a copy with no TMDB token has none. */
export const CANNOT_KEEP_BILL = "That double bill can’t be kept in your account.";

/** The line for a bill with a film that did not load from TMDB in time. It may the next time. */
export const BILL_DID_NOT_LOAD = "A film didn’t load, so the double bill wasn’t saved. Try again.";

/** The line for a bill with a film TMDB does not have. Sending it again cannot help. */
export const BILL_NOT_FOUND = "A film wasn’t found, so the double bill wasn’t saved.";

/** A refusal, as the store is told of it. Signed out, or signed in as another person, is "someone else". */
function refused(answer: Answer): Sent<DoubleBill[]> {
  if (!answer.answered) return { ok: false, reason: NO_ANSWER };
  const reason = answer.ok ? null : refusal(answer.body);
  const someoneElse = answer.status === 401 || (answer.status === 409 && reason === SIGNED_IN_AS_SOMEONE_ELSE);
  return { ok: false, reason: reason ?? NO_ANSWER, ...(someoneElse && { someoneElse }) };
}

/** A moment the server takes for a bill made earlier (lib/double-bills/wire.ts). Any other is left out, and the server uses its own clock. */
const momentToSend = (moment: string) => (Date.parse(moment) >= Date.parse(LOGGED_AT_EARLIEST) ? moment : undefined);

/** What the account keeps of a bill: its id, its two films in order, and its line. A film's director and running time are not the person's. */
type Kept = { id: string; first: number | undefined; second: number | undefined; line: string };
const keptOf = (bill: DoubleBill): Kept => ({ id: bill.id.toLowerCase(), first: bill.first.tmdbId, second: bill.second.tmdbId, line: bill.line });

/** True when the account would keep the same for both: the same bills, in the same order. */
export function sameBillsKept(a: DoubleBill[], b: DoubleBill[]): boolean {
  return a.length === b.length && a.every((bill, at) => JSON.stringify(keptOf(bill)) === JSON.stringify(keptOf(b[at])));
}

type Details = Pick<PairedFilm, "director" | "runtime" | "detailsChecked">;

/**
 * The account's side of double bills, through this site's own routes.
 *
 * A film's director and running time are asked for once by the profile and handed to the store with the bill
 * (lib/double-bills/details.ts). The account keeps the bill and not those: they are the film's. So what was found
 * out is remembered here, by film, for as long as the page is open, and put back on every bill the account gives.
 * It says nothing about any person.
 */
export function billsAccount(): Account<DoubleBill[]> {
  const found = new Map<number, Details>();

  function remember(bills: DoubleBill[]): void {
    for (const film of bills.flatMap((bill) => [bill.first, bill.second])) {
      if (film.tmdbId === undefined || !(film.director || film.runtime || film.detailsChecked)) continue;
      const known = found.get(film.tmdbId);
      found.set(film.tmdbId, {
        director: film.director ?? known?.director,
        runtime: film.runtime ?? known?.runtime,
        detailsChecked: film.detailsChecked ?? known?.detailsChecked,
      });
    }
  }

  function withFound<Film extends PairedFilm>(film: Film): Film {
    const known = film.tmdbId === undefined ? undefined : found.get(film.tmdbId);
    if (!known) return film;
    const director = film.director ?? known.director;
    const runtime = film.runtime ?? known.runtime;
    return { ...film, ...(director && { director }), ...(runtime && { runtime }), ...(known.detailsChecked && { detailsChecked: true }) };
  }

  const asShown = (bills: DoubleBill[]) => bills.map((bill) => ({ ...bill, first: withFound(bill.first), second: withFound(bill.second) }));

  return {
    async load(): Promise<AccountValue<DoubleBill[]>> {
      const answer = await ask("GET", BILLS_ROUTE);
      if (!answer.answered || !answer.ok) return "failed";
      const kept = billsAnswerSchema.safeParse(answer.body);
      if (!kept.success) return "failed";
      if (kept.data.keptIn === "browser") return { keptIn: "browser" };
      return { keptIn: "account", person: kept.data.person, value: asShown(kept.data.bills) };
    },

    /**
     * A new bill, a new line, a bill turned around, one removed and a new order are all one PUT that carries every
     * bill, in order. It says what the bills should be, not what to add, so it is safe to send twice.
     */
    async send(person, before, after): Promise<Sent<DoubleBill[]>> {
      remember(after);
      // Only a film's details were filled in. The account keeps none of that, so there is nothing to send.
      if (sameBillsKept(before, after)) return { ok: true, value: after };

      const bills = after.map((bill) => ({ ...keptOf(bill), createdAt: momentToSend(bill.createdAt) }));
      // Nothing is sent when one bill cannot be kept: the bills on screen go back to what is saved.
      if (!bills.every((bill) => bill.first !== undefined && bill.second !== undefined && z.uuid().safeParse(bill.id).success)) {
        return { ok: false, reason: CANNOT_KEEP_BILL };
      }

      const answer = await ask("PUT", BILLS_ROUTE, { person, body: { bills }, outlivesPage: true });
      const saved = answer.answered && answer.ok ? savedBillsAnswerSchema.safeParse(answer.body) : null;
      if (!saved?.success) return refused(answer);
      if (saved.data.notSaved.length === 0) return { ok: true, value: asShown(saved.data.bills) };
      // The rest was saved. The store reads the account again, so the profile shows exactly what it holds.
      const didNotLoad = saved.data.notSaved.some((bill) => bill.reason === "film-unavailable");
      return { ok: false, reason: didNotLoad ? BILL_DID_NOT_LOAD : BILL_NOT_FOUND };
    },
  };
}
