import { check } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithPerson, personNotFound } from "@/lib/people/answers";
import { publicReviewsBy } from "@/lib/people/profile";
import { personReviewsAskedSchema, personSchema, type PersonReviewsAnswer } from "@/lib/people/shown";

type Context = { params: Promise<{ username: string }> };

/**
 * One page of the reviews a person has published, as the signed-in person may read them: the newest watch day
 * first. `?after=` is the `next` of the page before. A review kept private, one on a log that is "only me", and
 * one that was taken down are never here.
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

  // 2. Is what they sent valid? The cursor here, the address just below.
  const asked = check(personReviewsAskedSchema, { after: new URL(request.url).searchParams.get("after") ?? undefined });
  if (asked instanceof Response) return asked;
  const person = personSchema.safeParse(await params);

  // 3. Read, as reader.id. Whether this reader may be shown the person is decided in the query itself.
  return answerWithPerson(async () => {
    if (!person.success) return personNotFound();
    const page = await publicReviewsBy(reader.id, person.data.username, asked);
    if (page === null) return personNotFound();
    return Response.json(page satisfies PersonReviewsAnswer);
  });
}
