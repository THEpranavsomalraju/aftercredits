import { check, refuseChangedAccount, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithLists, listNotFound } from "@/lib/lists/answers";
import { changeList, removeList } from "@/lib/lists/database";
import { changeListSchema, listAddressSchema, type ListAnswer, type RemovedListAnswer } from "@/lib/lists/wire";

type Context = { params: Promise<{ id: string }> };

/** Changes the name, description or ranking of one of the signed-in person's lists, and answers with the list as saved. */
export async function PATCH(request: Request, { params }: Context) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("lists-write", user.id);
  if (over) return over;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  // Text that could never be a list's id is answered as a list nobody has.
  const address = listAddressSchema.safeParse(await params);
  if (!address.success) return listNotFound();
  const change = check(changeListSchema, await sentBody(request));
  if (change instanceof Response) return change;

  return answerWithLists(async () => {
    // Someone else's list is not found here, exactly as a list nobody has.
    const list = await changeList(user.id, address.data.id, change);
    if (list === null) return listNotFound();
    return Response.json({ list } satisfies ListAnswer);
  });
}

/** Deletes one of the signed-in person's lists. A list that is not there answers 404, which the browser treats as done. */
export async function DELETE(request: Request, { params }: Context) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("lists-write", user.id);
  if (over) return over;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  const address = listAddressSchema.safeParse(await params);
  if (!address.success) return listNotFound();

  return answerWithLists(async () => {
    const removed = await removeList(user.id, address.data.id);
    if (removed === null) return listNotFound();
    return Response.json({ removed } satisfies RemovedListAnswer);
  });
}
