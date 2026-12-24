import { z } from "zod";
import { check } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { logNotFound } from "@/lib/logs/answers";
import { idSchema } from "@/lib/logs/wire";
import { answerWithMyCheck } from "@/lib/reviews/check/answers";
import { myReviewCheck } from "@/lib/reviews/check/mine";

const paramsSchema = z.object({ id: idSchema });
type Context = { params: Promise<{ id: string }> };

/**
 * What the review check found in one of the signed-in person's own reviews (#44): the tab it sits in, why
 * when that is Thoughts, their appeal, and the words it read as not watched. None of the other words it quoted. Only the writer
 * gets this. A log that is someone else's is not found, like one that does not exist.
 */
export async function GET(_request: Request, { params }: Context) {
  // 1. Who is asking? Signed out gets a 401.
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  // 2. Is what they sent valid?
  const log = check(paramsSchema, await params);
  if (log instanceof Response) return log;

  // 3. Read, as user.id.
  return answerWithMyCheck(async () => {
    const answer = await myReviewCheck(user.id, log.id);
    return answer === null ? logNotFound() : Response.json(answer);
  });
}
