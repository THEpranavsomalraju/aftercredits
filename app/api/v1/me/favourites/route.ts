import { check, refuseChangedAccount, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { answerWithFavourites } from "@/lib/favourites/answers";
import { listFavourites, setFavourites } from "@/lib/favourites/database";
import { refuseOverLimit } from "@/lib/limits";
import { filmsToFetch } from "@/lib/logs/films";
import { favouritesToKeepSchema, type FavouritesAnswer, type SavedFavouritesAnswer } from "@/lib/favourites/wire";

/**
 * The signed-in person's own favourites, in the order they chose, and whose they are.
 * On a copy of the site with no database it says the browser keeps them, and the browser then does.
 */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;

  if (!databaseConfigured()) return Response.json({ keptIn: "browser" } satisfies FavouritesAnswer);

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  return answerWithFavourites(async () => {
    const answer: FavouritesAnswer = { keptIn: "account", person: user.id, favourites: await listFavourites(user.id) };
    return Response.json(answer);
  });
}

/**
 * Makes the signed-in person's favourites exactly the films sent, in that order. Adding a film, removing one and
 * a new order all come through here. A film that could not be loaded is left out and named in `notSaved`.
 */
export async function PUT(request: Request) {
  // 1. Who is asking? Signed out gets a 401.
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("favourites-write", user.id);
  if (over) return over;

  // 2. Is this browser still showing the favourites of the person who is signed in?
  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  // 3. Is what they sent valid?
  const body = check(favouritesToKeepSchema, await sentBody(request));
  if (body instanceof Response) return body;

  // 4. Do the work, as user.id.
  return answerWithFavourites(async () => {
    // A film we do not have is fetched from TMDB, and that has a limit of its own, counted in films.
    const overFilms = await refuseOverLimit("films-fetch", user.id, { cost: await filmsToFetch(body.films) });
    if (overFilms) return overFilms;

    return Response.json((await setFavourites(user.id, body.films)) satisfies SavedFavouritesAnswer);
  });
}
