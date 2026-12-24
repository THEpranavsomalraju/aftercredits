import { z } from "zod";
import { check } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { logNotFound } from "@/lib/logs/answers";
import { idSchema } from "@/lib/logs/wire";
import { answerWithMyCheck } from "@/lib/reviews/check/answers";
import { sayIWatched } from "@/lib/reviews/check/mine";

const paramsSchema = z.object({ id: idSchema });
type Context = { params: Promise<{ id: string }> };

/**
 * "I watched it": the writer's word against the check's reading that their text says they did not (#44). It
 * takes nothing but the log in the address and wins at once: the rating counts toward the Everyone score again,
 * until the words change. Someone else's log is not found.
 */
export async function POST(_request: Request, { params }: Context) {
  // 1. Who is asking? Signed out gets a 401.
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("logs-write", user.id);
  if (over) return over;

  // 2. Is what they sent valid?
  const log = check(paramsSchema, await params);
  if (log instanceof Response) return log;

  // 3. Do the work, as user.id.
  return answerWithMyCheck(async () => {
    const answer = await sayIWatched(user.id, log.id);
    return answer === null ? logNotFound() : Response.json(answer);
  });
}
