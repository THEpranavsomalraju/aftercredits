import { check, CHECK_WHAT_YOU_SENT, refuse, refuseChangedAccount } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { filmNotFound, filmUnavailable } from "@/lib/logs/answers";
import { filmsToFetch } from "@/lib/logs/films";
import { answerWithSaved, notInWantToWatch, wantToWatchFull } from "@/lib/saved/answers";
import { addSavedFilm, removeSavedFilm } from "@/lib/saved/database";
import { saveFilmSchema, savedFilmAddressSchema, type RemovedSavedAnswer, type SavedFilmAnswer } from "@/lib/saved/wire";

type Context = { params: Promise<{ tmdbId: string }> };

/** What the request carries as JSON. Nothing at all is an empty body, which a save may be. Text that is not JSON is null. */
async function bodyOrNothing(request: Request): Promise<unknown> {
  const text = await request.text().catch(() => null);
  if (text === null) return null;
  if (text.trim() === "") return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * Puts one film under the signed-in person's "Want to watch": 201 with the film as saved. Sending it again is a
 * 200 with the row that was there, untouched, so a save with no answer can be sent again.
 */
export async function PUT(request: Request, { params }: Context) {
  // 1. Who is asking? Signed out gets a 401.
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("saved-write", user.id);
  if (over) return over;

  // 2. Is this browser still showing the list of the person who is signed in?
  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  // 3. Is what they sent valid? This covers the address and the body.
  const film = check(savedFilmAddressSchema, await params);
  if (film instanceof Response) return film;
  const sent = await bodyOrNothing(request);
  if (sent === null) return refuse(400, CHECK_WHAT_YOU_SENT);
  const body = check(saveFilmSchema, sent);
  if (body instanceof Response) return body;

  // 4. Do the work, as user.id.
  return answerWithSaved(async () => {
    // A film we do not have is fetched from TMDB, and that has a limit of its own.
    const overFilms = await refuseOverLimit("films-fetch", user.id, { cost: await filmsToFetch([film.tmdbId]) });
    if (overFilms) return overFilms;

    const added = await addSavedFilm(user.id, { tmdbId: film.tmdbId, savedAt: body.savedAt });
    if (added === "film-not-found") return filmNotFound();
    if (added === "film-unavailable") return filmUnavailable();
    if (added === "full") return wantToWatchFull();
    return Response.json({ film: added.film } satisfies SavedFilmAnswer, { status: added.made ? 201 : 200 });
  });
}

/** Takes one film off the signed-in person's "Want to watch". A film that is not there answers 404, which the browser treats as done. */
export async function DELETE(request: Request, { params }: Context) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("saved-write", user.id);
  if (over) return over;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  const film = check(savedFilmAddressSchema, await params);
  if (film instanceof Response) return film;

  return answerWithSaved(async () => {
    const removed = await removeSavedFilm(user.id, film.tmdbId);
    if (removed === null) return notInWantToWatch();
    return Response.json({ removed } satisfies RemovedSavedAnswer);
  });
}
