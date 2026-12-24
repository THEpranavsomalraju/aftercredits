import { z } from "zod";
import { check } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { logNotFound } from "@/lib/logs/answers";
import { idSchema } from "@/lib/logs/wire";
import { answerWithMyCheck, notInThoughts } from "@/lib/reviews/check/answers";
import { appealMyReview } from "@/lib/reviews/check/mine";

const paramsSchema = z.object({ id: idSchema });
type Context = { params: Promise<{ id: string }> };

/**
 * "This is a review": the writer of a text that sits in Thoughts asks for a person to decide (#44). It takes
 * nothing but the log in the address, and moves nothing by itself. Once for the same words: a second press saves
 * nothing and answers with the appeal as it stands. Someone else's log is not found.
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
    const answer = await appealMyReview(user.id, log.id);
    if (answer === null) return logNotFound();
    if (answer === "not-in-thoughts") return notInThoughts();
    return Response.json(answer);
  });
}
