import { z } from "zod";
import { check, refuse, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithLogs, DATE_NEEDED, logNotFound, refuseChangedAccount, tooMuchText } from "@/lib/logs/answers";
import { RATING_NEEDED } from "@/lib/logs/log";
import { changeLog, removeLog } from "@/lib/logs/saved";
import { checkAfterSaving } from "@/lib/reviews/check/run";
import { idSchema, logChangeSchema, type LogAnswer, type RemovedAnswer } from "@/lib/logs/wire";

const paramsSchema = z.object({ id: idSchema });
type Context = { params: Promise<{ id: string }> };

/** Changes one of the signed-in person's own logs. Only the fields that are sent change. */
export async function PATCH(request: Request, { params }: Context) {
  // 1. Who is asking? Signed out gets a 401.
  const user = await requireUser();
  if (user instanceof Response) return user;

  // Are they over the limit for writes? A 429 that says when to try again.
  const over = await refuseOverLimit("logs-write", user.id);
  if (over) return over;

  // 2. Is this browser still showing the log of the person who is signed in?
  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  // 3. Is what they sent valid? This covers the address and the body.
  const log = check(paramsSchema, await params);
  if (log instanceof Response) return log;
  const change = check(logChangeSchema, await sentBody(request));
  if (change instanceof Response) return change;

  // 4. Do the work, as user.id. A log that is someone else's is not found, like one that does not exist.
  return answerWithLogs(async () => {
    const changed = await changeLog(user.id, log.id, change);
    if (changed === null) return logNotFound();
    if (changed === "needs-rating") return refuse(400, RATING_NEEDED);
    if (changed === "needs-date") return refuse(400, DATE_NEEDED);
    if (changed === "too-much-text") return tooMuchText();
    // The review check reads the review again if its words changed, once this answer is on its way (#44).
    checkAfterSaving(changed.id);
    return Response.json({ log: changed } satisfies LogAnswer);
  });
}

/** Removes one of the signed-in person's own logs. A log already gone answers 404, which the browser treats as done. */
export async function DELETE(request: Request, { params }: Context) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("logs-write", user.id);
  if (over) return over;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  const log = check(paramsSchema, await params);
  if (log instanceof Response) return log;

  return answerWithLogs(async () => {
    const removed = await removeLog(user.id, log.id);
    if (removed === null) return logNotFound();
    return Response.json({ removed } satisfies RemovedAnswer);
  });
}
