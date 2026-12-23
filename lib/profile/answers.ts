import { logDatabaseFailure } from "@/lib/db";
import type { ProfileAnswer } from "./details";

// The answers the routes under /api/v1/me/profile share.

/** A successful answer. Its shape is what the browser checks with profileAnswerSchema. */
export function profileAnswer(answer: ProfileAnswer): Response {
  return Response.json(answer);
}

/** For a write on a copy of the site with no database. Nothing was saved, so it does not say it was. */
export function noDatabase(): Response {
  return Response.json({ error: "Profiles cannot be saved on this copy of the site yet." }, { status: 503 });
}

/** For a database that did not answer, or refused. The reason goes to the server's log, never to the person. */
export function databaseFailed(error: unknown): Response {
  logDatabaseFailure(error);
  return Response.json({ error: "We could not reach your profile just now. Nothing was changed. Try again in a moment." }, { status: 503 });
}
