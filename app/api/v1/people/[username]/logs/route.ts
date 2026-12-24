import { check } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithPerson, personNotFound } from "@/lib/people/answers";
import { publicLogsOf } from "@/lib/people/profile";
import { personLogsAskedSchema, personSchema, type PersonLogsAnswer } from "@/lib/people/shown";

type Context = { params: Promise<{ username: string }> };

/**
 * One page of a person's log as the signed-in person may be shown it: the newest watch day first. `?after=` is
 * the `next` of the page before, and `?year=2025` narrows it to the films watched in that year. A log that is
 * "only me" is never here, and a person with only such logs answers exactly as a person who logged nothing.
 *
 * A username nobody has, a person a block stands between, and text that could never be a username all answer
 * the same 404.
 */
export async function GET(request: Request, { params }: Context) {
  // 1. Who is asking? Signed out gets a 401.
  const reader = await requireUser();
  if (reader instanceof Response) return reader;

  const over = await refuseOverLimit("people-read", reader.id);
  if (over) return over;

  // 2. Is what they sent valid? The cursor and the year here, the address just below.
  const sent = new URL(request.url).searchParams;
  const asked = check(personLogsAskedSchema, { after: sent.get("after") ?? undefined, year: sent.get("year") ?? undefined });
  if (asked instanceof Response) return asked;
  const person = personSchema.safeParse(await params);

  // 3. Read, as reader.id. Whether this reader may be shown the person is decided in the query itself.
  return answerWithPerson(async () => {
    if (!person.success) return personNotFound();
    const page = await publicLogsOf(reader.id, person.data.username, asked);
    if (page === null) return personNotFound();
    return Response.json(page satisfies PersonLogsAnswer);
  });
}
