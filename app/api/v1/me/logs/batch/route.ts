import { check, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { answerWithLogs, refuseChangedAccount } from "@/lib/logs/answers";
import { saveBatch } from "@/lib/logs/saved";
import { logBatchSchema, type BatchAnswer } from "@/lib/logs/wire";

/**
 * Adds, changes and removes many of the signed-in person's own logs in one request, saved together. An import
 * and its undo come through here. One log that cannot be saved does not stop the rest: the answer names it in
 * `notSaved` with the reason, and a log that is someone else's is "not-found" like one that does not exist.
 */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  const batch = check(logBatchSchema, await sentBody(request));
  if (batch instanceof Response) return batch;

  return answerWithLogs(async () => Response.json((await saveBatch(user.id, batch)) satisfies BatchAnswer));
}
