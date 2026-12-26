import { check, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { databaseConfigured } from "@/lib/db";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithLogs, filmNotFound, filmUnavailable, idTaken, logFull, refuseChangedAccount, tooMuchText } from "@/lib/logs/answers";
import { filmsToFetch } from "@/lib/logs/films";
import { addLog, listLogs } from "@/lib/logs/saved";
import { checkAfterSaving, checkOnVisit } from "@/lib/reviews/check/run";
import { logsPageSchema, newLogSchema, type LogAnswer, type LogsAnswer } from "@/lib/logs/wire";

/**
 * One page of the signed-in person's own logs, in order of id. `?after=` is the `next` of the page before.
 * On a copy of the site with no database it says the browser keeps the log, and the browser then does.
 */
export async function GET(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  if (!databaseConfigured()) return Response.json({ keptIn: "browser" } satisfies LogsAnswer);

  const over = await refuseOverLimit("me-read", user.id);
  if (over) return over;

  const page = check(logsPageSchema, { after: new URL(request.url).searchParams.get("after") ?? undefined });
  if (page instanceof Response) return page;

  return answerWithLogs(async () => {
    const answer: LogsAnswer = { keptIn: "account", person: user.id, ...(await listLogs(user.id, page.after)) };
    // A page asks for the first page of logs once as it opens. Reviews of this person's that still wait for the
    // review check are asked about then, once this answer is on its way (#372).
    if (page.after === undefined) checkOnVisit(user.id);
    return Response.json(answer);
  });
}

/**
 * Adds one log to the signed-in person's own log: 201 with the log as saved. The browser chooses the id, so when
 * no answer comes back it can send the same log again: the second time is a 200 with the row that was there.
 */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("logs-write", user.id);
  if (over) return over;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  const log = check(newLogSchema, await sentBody(request));
  if (log instanceof Response) return log;

  return answerWithLogs(async () => {
    // A film we do not have is fetched from TMDB, and that has a limit of its own.
    const overFilms = await refuseOverLimit("films-fetch", user.id, { cost: await filmsToFetch([log.tmdbId]) });
    if (overFilms) return overFilms;

    const added = await addLog(user.id, log);
    if (added === "film-not-found") return filmNotFound();
    if (added === "film-unavailable") return filmUnavailable();
    if (added === "full") return logFull();
    if (added === "too-much-text") return tooMuchText();
    if (added === "taken") return idTaken();
    // The review check reads a public review once this answer is on its way (#44). It never slows or fails the save.
    checkAfterSaving(user.id);
    return Response.json({ log: added.log } satisfies LogAnswer, { status: added.made ? 201 : 200 });
  });
}
