import { check, refuseChangedAccount, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { answerWithBills } from "@/lib/double-bills/answers";
import { listBills, setBills } from "@/lib/double-bills/database";
import { billsToKeepSchema, type BillsAnswer, type SavedBillsAnswer } from "@/lib/double-bills/wire";
import { refuseOverLimit } from "@/lib/limits";
import { filmsToFetch } from "@/lib/logs/films";

/**
 * The signed-in person's own double bills, in the order they chose, and whose they are.
 * On a copy of the site with no database it says the browser keeps them, and the browser then does.
 */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  if (!databaseConfigured()) return Response.json({ keptIn: "browser" } satisfies BillsAnswer);

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  return answerWithBills(async () => {
    const answer: BillsAnswer = { keptIn: "account", person: user.id, bills: await listBills(user.id) };
    return Response.json(answer);
  });
}

/**
 * Makes the signed-in person's double bills exactly the ones sent, in that order. A new bill, a new line, a bill
 * turned around, one removed and a new order all come through here. A bill with a film that could not be loaded
 * is left out and named in `notSaved`.
 */
export async function PUT(request: Request) {
  // 1. Who is asking? Signed out gets a 401.
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("double-bills-write", user.id);
  if (over) return over;

  // 2. Is this browser still showing the bills of the person who is signed in?
  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  // 3. Is what they sent valid?
  const body = check(billsToKeepSchema, await sentBody(request));
  if (body instanceof Response) return body;

  // 4. Do the work, as user.id.
  return answerWithBills(async () => {
    // A film we do not have is fetched from TMDB, and that has a limit of its own, counted in films.
    const films = body.bills.flatMap((bill) => [bill.first, bill.second]);
    const overFilms = await refuseOverLimit("films-fetch", user.id, { cost: await filmsToFetch(films) });
    if (overFilms) return overFilms;

    return Response.json((await setBills(user.id, body.bills)) satisfies SavedBillsAnswer);
  });
}
