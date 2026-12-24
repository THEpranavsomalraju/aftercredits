import { requireUser } from "@/lib/auth/session";
import { answerWithRecord } from "@/lib/calls/answers";
import { listRecord } from "@/lib/calls/database";
import type { RecordAnswer } from "@/lib/calls/wire";
import { databaseConfigured } from "@/lib/db";
import { refuseOverLimit } from "@/lib/limits";

/**
 * The signed-in person's own record: their calls, and the site's guesses, beside what they gave. Newest made
 * first, and whose it is. Nobody else's record can be asked for: the route takes nothing from the request.
 * On a copy of the site with no database it says the browser keeps it, and the browser then does.
 */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  if (!databaseConfigured()) return Response.json({ keptIn: "browser" } satisfies RecordAnswer);

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  return answerWithRecord(async () => {
    const answer: RecordAnswer = { keptIn: "account", person: user.id, entries: await listRecord(user.id) };
    return Response.json(answer);
  });
}
