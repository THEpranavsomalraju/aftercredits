import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithPublicLists, listNotFound } from "@/lib/lists/answers";
import { listFor } from "@/lib/lists/public";
import { listAddressSchema, type PublicListAnswer } from "@/lib/lists/wire";

type Context = { params: Promise<{ id: string }> };

/**
 * One list with its films: the signed-in person's own, or one its owner lets other people read. Anything else is
 * a 404, the same answer as a list that does not exist, so nobody can learn that a private list is there.
 */
export async function GET(_request: Request, { params }: Context) {
  const reader = await requireUser();
  if (reader instanceof Response) return reader;

  const over = await refuseOverLimit("people-read", reader.id);
  if (over) return over;

  // Text that could never be a list's id is answered as a list nobody has.
  const address = listAddressSchema.safeParse(await params);

  return answerWithPublicLists(async () => {
    if (!address.success) return listNotFound();
    const list = await listFor(address.data.id, reader.id);
    if (list === null) return listNotFound();
    return Response.json({ list } satisfies PublicListAnswer);
  });
}
