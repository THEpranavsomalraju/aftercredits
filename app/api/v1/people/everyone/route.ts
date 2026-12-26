import { check } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithPerson } from "@/lib/people/answers";
import { everyoneFor } from "@/lib/people/everyone";
import { everyoneAskedSchema, type EveryoneAnswer } from "@/lib/people/shown";

/**
 * One page of everyone on Halation, the newest account first: /api/v1/people/everyone?page=2
 *
 * Signed-in people only. Who is listed is decided as the search for a person decides it: never the person
 * asking, a person who has not chosen a username, or a person a block stands between in either direction, and
 * nothing in the answer says anyone was left out. Each person comes with their name, their username and whether
 * the person asking follows them, and nothing else: no email, no account id, no day they joined and no count of
 * any kind. `page` is a whole number from 1 to EVERYONE_MAX_PAGES, and anything else is a 400.
 */
export async function GET(request: Request) {
  // 1. Who is asking? Signed out gets a 401.
  const reader = await requireUser();
  if (reader instanceof Response) return reader;

  const over = await refuseOverLimit("people-everyone", reader.id);
  if (over) return over;

  // 2. Is what they sent valid?
  const asked = check(everyoneAskedSchema, { page: new URL(request.url).searchParams.get("page") ?? undefined });
  if (asked instanceof Response) return asked;

  // 3. Read, as reader.id. Who this reader may be shown is decided in the query itself.
  return answerWithPerson(async () => Response.json((await everyoneFor(reader.id, asked.page)) satisfies EveryoneAnswer));
}
