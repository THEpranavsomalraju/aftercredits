import { check, refuseChangedAccount, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { answerWithSaved } from "@/lib/saved/answers";
import { saveSavedBatch } from "@/lib/saved/database";
import { savedBatchSchema, type SavedBatchAnswer } from "@/lib/saved/wire";

/**
 * Adds many films to the signed-in person's "Want to watch", and takes many off, in one request, saved together.
 * An import and its undo come through here. One film that cannot be saved does not stop the rest: the answer
 * names it in `notSaved` with the reason.
 */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  const batch = check(savedBatchSchema, await sentBody(request));
  if (batch instanceof Response) return batch;

  return answerWithSaved(async () => Response.json((await saveSavedBatch(user.id, batch)) satisfies SavedBatchAnswer));
}
