import { check } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithPerson, personNotFound } from "@/lib/people/answers";
import { sharedPageWith, sharedWith } from "@/lib/people/shared";
import { personSchema, sharedAskedSchema, type SharedAnswer, type SharedPageAnswer } from "@/lib/people/shown";

type Context = { params: Promise<{ username: string }> };

/**
 * "You and them": what the signed-in person and the person in the address both rated. Without `?page=` it is how
 * many films that is and the first few of each group: both loved, they loved and new to the asker, and the films
 * the two disagree on. `?page=1` and on is every film both rated, in alphabetical order.
 *
 * It is only ever between the asker and the person named: the asker comes from the sign-in, and nothing sent can
 * name a second person. Only logs that are not "only me" count, on both sides. There is no percentage and no
 * score in it.
 *
 * A username nobody has, a person a block stands between, the asker's own username, and text that could never be
 * a username all answer the same 404.
 */
export async function GET(request: Request, { params }: Context) {
  // 1. Who is asking? Signed out gets a 401.
  const reader = await requireUser();
  if (reader instanceof Response) return reader;

  // A count of its own: this reads every rated log of both people.
  const over = await refuseOverLimit("people-shared", reader.id);
  if (over) return over;

  // 2. Is what they sent valid? The page here, the address just below.
  const asked = check(sharedAskedSchema, { page: new URL(request.url).searchParams.get("page") ?? undefined });
  if (asked instanceof Response) return asked;
  const person = personSchema.safeParse(await params);

  // 3. Read, as reader.id. Whether this reader may be shown the person is decided in the query itself.
  return answerWithPerson(async () => {
    if (!person.success) return personNotFound();
    if (asked.page !== undefined) {
      const page = await sharedPageWith(reader.id, person.data.username, asked.page);
      return page === null ? personNotFound() : Response.json(page satisfies SharedPageAnswer);
    }
    const shared = await sharedWith(reader.id, person.data.username);
    return shared === null ? personNotFound() : Response.json(shared satisfies SharedAnswer);
  });
}
