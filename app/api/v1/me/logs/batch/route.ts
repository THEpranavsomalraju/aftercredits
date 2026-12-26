import { after } from "next/server";
import { check, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { fillColoursOfLoggedFilms } from "@/lib/card/fill";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithLogs, refuseChangedAccount } from "@/lib/logs/answers";
import { filmsToFetch } from "@/lib/logs/films";
import { saveBatch } from "@/lib/logs/saved";
import { checkAfterSaving } from "@/lib/reviews/check/run";
import { logBatchSchema, type BatchAnswer } from "@/lib/logs/wire";

/**
 * Adds, changes and removes many of the signed-in person's own logs in one request, saved together. An import
 * and its undo come through here, and so does publishing a private review from the review screen or Your log. One log that cannot be saved does not stop the rest: the answer names it in
 * `notSaved` with the reason, and a log that is someone else's is "not-found" like one that does not exist.
 */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("logs-batch", user.id);
  if (over) return over;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  const batch = check(logBatchSchema, await sentBody(request));
  if (batch instanceof Response) return batch;

  return answerWithLogs(async () => {
    // Counted in films and not in requests, because one request can name LOG_BATCH_MAX films we do not have, and
    // each is a question to TMDB. Over the limit nothing is fetched and nothing is saved.
    const overFilms = await refuseOverLimit("films-fetch", user.id, { cost: await filmsToFetch(batch.add.map((log) => log.tmdbId)) });
    if (overFilms) return overFilms;

    const saved = await saveBatch(user.id, batch);
    // The films these logs named get their poster colour once the answer has gone out, so the person's card is
    // in colour the first time they open it and the import waits for nothing.
    const added = batch.add.map((log) => log.tmdbId);
    if (added.length > 0) after(() => fillColoursOfLoggedFilms(added));
    // The review check reads the public reviews this left with no answers, once this answer is on its way and a
    // few at a time (#372): a file's reviews, and a private review that "Publish this review" or "Publish N
    // reviews" has just published. It never slows or fails the save, and a private review is never sent.
    if (batch.add.length > 0 || batch.change.length > 0) checkAfterSaving(user.id);
    return Response.json(saved satisfies BatchAnswer);
  });
}
