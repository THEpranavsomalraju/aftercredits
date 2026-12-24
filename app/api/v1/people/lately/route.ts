import { check } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithPerson } from "@/lib/people/answers";
import { latelyFor } from "@/lib/people/lately";
import { latelyAskedSchema, type LatelyAnswer } from "@/lib/people/shown";

/**
 * One page of what the people the signed-in person follows watched, the newest watch day first:
 * /api/v1/people/lately?by=mara&after=… `?after=` is the `next` of the page before, and `?by=` narrows it to one
 * person they follow.
 *
 * Whose watches these are is the reader's own follows, read on the server. Nothing sent can widen it: `by` with a
 * person they do not follow, a person a block stands between, or a username nobody has gives no watches, and the
 * three are never told apart. Text that could never be a username is a 400. A log that is "only me" is never here, and neither is who a film was watched
 * with, a tag or the details line.
 */
export async function GET(request: Request) {
  // 1. Who is asking? Signed out gets a 401.
  const reader = await requireUser();
  if (reader instanceof Response) return reader;

  const over = await refuseOverLimit("people-read", reader.id);
  if (over) return over;

  // 2. Is what they sent valid?
  const sent = new URL(request.url).searchParams;
  const asked = check(latelyAskedSchema, { by: sent.get("by") ?? undefined, after: sent.get("after") ?? undefined });
  if (asked instanceof Response) return asked;

  // 3. Read, as reader.id.
  return answerWithPerson(async () => Response.json((await latelyFor(reader.id, asked)) satisfies LatelyAnswer));
}
