import { check, refuseChangedAccount, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithLists, listNotFound } from "@/lib/lists/answers";
import { setListFilms } from "@/lib/lists/database";
import { filmsToFetch } from "@/lib/logs/films";
import { listAddressSchema, listFilmsSchema, type ListFilmsAnswer } from "@/lib/lists/wire";

type Context = { params: Promise<{ id: string }> };

/**
 * Makes one of the signed-in person's lists hold exactly the films sent, in that order, with their notes.
 * Adding a film, removing one, a note and a new order all come through here. A film that could not be loaded is
 * left out and named in `notSaved`, and the rest is saved.
 */
export async function PUT(request: Request, { params }: Context) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("lists-write", user.id);
  if (over) return over;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  // Text that could never be a list's id is answered as a list nobody has.
  const address = listAddressSchema.safeParse(await params);
  if (!address.success) return listNotFound();
  const body = check(listFilmsSchema, await sentBody(request));
  if (body instanceof Response) return body;

  return answerWithLists(async () => {
    // Counted in films and not in requests, because one request can name LIST_FILMS_MAX films we do not have, and
    // each is a question to TMDB. Over the limit nothing is fetched and nothing is saved.
    const overFilms = await refuseOverLimit("films-fetch", user.id, { cost: await filmsToFetch(body.films.map((film) => film.tmdbId)) });
    if (overFilms) return overFilms;

    // Someone else's list is not found here, exactly as a list nobody has, and nothing is written.
    const saved = await setListFilms(user.id, address.data.id, body.films);
    if (saved === null) return listNotFound();
    return Response.json(saved satisfies ListFilmsAnswer);
  });
}
