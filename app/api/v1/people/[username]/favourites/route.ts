import { requireUser } from "@/lib/auth/session";
import { answerWithPublicFavourites } from "@/lib/favourites/answers";
import { favouritesOf } from "@/lib/favourites/database";
import { refuseOverLimit } from "@/lib/limits";
import type { PublicFavouritesAnswer } from "@/lib/favourites/wire";
import { personAddressSchema } from "@/lib/lists/wire";
import { personNotFound } from "@/lib/people/answers";

type Context = { params: Promise<{ username: string }> };

/**
 * The favourites a person shows on their profile, in their order. A username nobody has, a person a block
 * stands between, and text that could never be a username all answer the same 404.
 */
export async function GET(_request: Request, { params }: Context) {
  const reader = await requireUser();
  if (reader instanceof Response) return reader;

  const over = await refuseOverLimit("people-read", reader.id);
  if (over) return over;

  const person = personAddressSchema.safeParse(await params);

  return answerWithPublicFavourites(async () => {
    if (!person.success) return personNotFound();
    const favourites = await favouritesOf(person.data.username, reader.id);
    if (favourites === null) return personNotFound();
    return Response.json({ favourites } satisfies PublicFavouritesAnswer);
  });
}
