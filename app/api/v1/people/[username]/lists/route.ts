import { check } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithPublicLists } from "@/lib/lists/answers";
import { publicListsOf } from "@/lib/lists/public";
import { listsPageSchema, personAddressSchema, type PublicListsAnswer } from "@/lib/lists/wire";
import { personNotFound } from "@/lib/people/answers";

type Context = { params: Promise<{ username: string }> };

/**
 * One page of the lists a person lets other people read, each with its films. `?after=` with the `next` of one
 * answer asks for the page after it. A list that is "only me" is never here, and a person with only such lists
 * answers exactly as a person who made none.
 *
 * A username nobody has, a person a block stands between, and text that could never be a username all answer
 * the same 404.
 */
export async function GET(request: Request, { params }: Context) {
  const reader = await requireUser();
  if (reader instanceof Response) return reader;

  const over = await refuseOverLimit("people-read", reader.id);
  if (over) return over;

  const page = check(listsPageSchema, { after: new URL(request.url).searchParams.get("after") ?? undefined });
  if (page instanceof Response) return page;
  const person = personAddressSchema.safeParse(await params);

  return answerWithPublicLists(async () => {
    if (!person.success) return personNotFound();
    const found = await publicListsOf(person.data.username, reader.id, page.after);
    if (found === null) return personNotFound();
    return Response.json(found satisfies PublicListsAnswer);
  });
}
