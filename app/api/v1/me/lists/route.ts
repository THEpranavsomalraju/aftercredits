import { check, refuseChangedAccount, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithLists, listIdTaken, listsFull } from "@/lib/lists/answers";
import { addList, listLists } from "@/lib/lists/database";
import { listsPageSchema, newListSchema, type ListAnswer, type ListsAnswer } from "@/lib/lists/wire";

/**
 * One page of the signed-in person's own lists, each with all its films, and whose lists they are. `?after=` with
 * the `next` of one answer asks for the page after it. On a copy of the site with no database it says the browser
 * keeps the lists, and the browser then does.
 * There is no way to ask for another person's: the lists read are always those of whoever is signed in.
 */
export async function GET(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const page = check(listsPageSchema, { after: new URL(request.url).searchParams.get("after") ?? undefined });
  if (page instanceof Response) return page;

  if (!databaseConfigured()) return Response.json({ keptIn: "browser" } satisfies ListsAnswer);

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  return answerWithLists(async () => {
    const answer: ListsAnswer = { keptIn: "account", person: user.id, ...(await listLists(user.id, page.after)) };
    return Response.json(answer);
  });
}

/**
 * Makes a list for the signed-in person: 201 with the list as saved. Sending it again is a 200 with the list
 * that was there, untouched, so a request with no answer can be sent again. A new list is only theirs to read.
 */
export async function POST(request: Request) {
  // 1. Who is asking? Signed out gets a 401.
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("lists-write", user.id);
  if (over) return over;

  // 2. Is this browser still showing the lists of the person who is signed in?
  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  // 3. Is what they sent valid?
  const list = check(newListSchema, await sentBody(request));
  if (list instanceof Response) return list;

  // 4. Do the work, as user.id.
  return answerWithLists(async () => {
    const added = await addList(user.id, list);
    if (added === "taken") return listIdTaken();
    if (added === "full") return listsFull();
    return Response.json({ list: added.list } satisfies ListAnswer, { status: added.made ? 201 : 200 });
  });
}
