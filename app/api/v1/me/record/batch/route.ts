import { check, refuseChangedAccount, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { answerWithRecord } from "@/lib/calls/answers";
import { saveRecordBatch } from "@/lib/calls/database";
import { recordBatchSchema, type RecordBatchAnswer } from "@/lib/calls/wire";
import { refuseOverLimit } from "@/lib/limits";
import { filmsToFetch } from "@/lib/logs/films";

/**
 * Keeps entries in the signed-in person's record, and takes entries off it, in one request, saved together. A
 * call made, changed or taken back comes through here, and so does a call settled by a rating. One entry that
 * cannot be kept does not stop the rest: the answer names it in `notSaved` with the reason.
 */
export async function POST(request: Request) {
  // 1. Who is asking? Signed out gets a 401.
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("record-write", user.id);
  if (over) return over;

  // 2. Is this browser still showing the record of the person who is signed in?
  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  // 3. Is what they sent valid?
  const batch = check(recordBatchSchema, await sentBody(request));
  if (batch instanceof Response) return batch;

  // 4. Do the work, as user.id.
  return answerWithRecord(async () => {
    // Counted in films and not in requests, because one request can name RECORD_BATCH_MAX films we do not have, and
    // each is a question to TMDB. Over the limit nothing is fetched and nothing is kept.
    const overFilms = await refuseOverLimit("films-fetch", user.id, { cost: await filmsToFetch(batch.keep.map((entry) => entry.tmdbId)) });
    if (overFilms) return overFilms;

    return Response.json((await saveRecordBatch(user.id, batch)) satisfies RecordBatchAnswer);
  });
}
