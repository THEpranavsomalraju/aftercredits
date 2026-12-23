import { check, refuseChangedAccount, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { filmsToFetch } from "@/lib/logs/films";
import { answerWithSaved } from "@/lib/saved/answers";
import { saveSavedBatch } from "@/lib/saved/database";
import { savedBatchSchema, type SavedBatchAnswer } from "@/lib/saved/wire";

/**
 * Adds many films to the signed-in person's "Want to watch", and takes many off, in one request, saved together.
 * An import and its undo come through here. One film that cannot be saved does not stop the rest: the answer
 * names it in `notSaved` with the reason.
 */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("saved-batch", user.id);
  if (over) return over;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  const batch = check(savedBatchSchema, await sentBody(request));
  if (batch instanceof Response) return batch;

  return answerWithSaved(async () => {
    // Counted in films and not in requests, because one request can name SAVED_BATCH_MAX films we do not have, and
    // each is a question to TMDB. Over the limit nothing is fetched and nothing is saved.
    const overFilms = await refuseOverLimit("films-fetch", user.id, { cost: await filmsToFetch(batch.add.map((film) => film.tmdbId)) });
    if (overFilms) return overFilms;

    return Response.json((await saveSavedBatch(user.id, batch)) satisfies SavedBatchAnswer);
  });
}
