import type { z } from "zod";
import { databaseConfigured, logDatabaseFailure } from "@/lib/db";
import { formatWait } from "@/lib/format";
import { SIGNED_IN_AS_HEADER, SIGNED_IN_AS_SOMEONE_ELSE } from "./signed-in-as";

// The answers every route under /api/v1 gives in the same words: a refusal, a body of the wrong shape,
// a copy of the site with no database, and a database that failed. An error is always { error: string }.

/** The line for anything sent in the wrong shape. It never repeats Zod's own words. */
export const CHECK_WHAT_YOU_SENT = "Check what you sent.";

/** The line for a database that did not answer. Why it failed is never part of it. */
const DATABASE_FAILED = "The site didn’t answer. Nothing was changed. Try again.";

/** An error answer: the status, and one line in the site's voice (docs/VOICE.md) that says what to do next. */
export function refuse(status: 400 | 404 | 409 | 503, error: string): Response {
  return Response.json({ error }, { status });
}

/** The line for a person who is over a rate limit (lib/limits). It says when to try again. */
export function tooManyLine(waitSeconds: number): string {
  return `That’s too many in a short time. Try again in ${formatWait(waitSeconds)}.`;
}

/** The answer for a person who is over a rate limit: a 429 that says, to the person and to the browser, when to try again. */
export function tooMany(waitSeconds: number): Response {
  const seconds = Math.max(1, Math.ceil(waitSeconds));
  return Response.json({ error: tooManyLine(seconds) }, { status: 429, headers: { "Retry-After": String(seconds) } });
}

/**
 * Checks what was sent against a schema. Gives the checked value, or the 400 for the route to return:
 *
 *   const body = check(schema, await sentBody(request));
 *   if (body instanceof Response) return body;
 *
 * A rule we wrote a line for answers with that line. Anything else, such as a missing field or a number where
 * text belongs, gets the plain line, because Zod's own words are not written for a visitor.
 */
export function check<Schema extends z.ZodType>(schema: Schema, sent: unknown): z.output<Schema> | Response {
  // A line written on a rule in the schema wins over the one given here, so this is only the fallback.
  const checked = schema.safeParse(sent, { error: () => CHECK_WHAT_YOU_SENT });
  return checked.success ? checked.data : refuse(400, checked.error.issues[0].message);
}

/** The JSON a request carries, or null when it is not JSON at all, which no schema here accepts. */
export async function sentBody(request: Request): Promise<unknown> {
  return request.json().catch(() => null);
}

/**
 * The guard against a changed account, for every route that writes what a person keeps. Null when the write may
 * go on. See SIGNED_IN_AS_HEADER. `userId` is the id requireUser() gave, and it alone decides whose rows are written.
 */
export function refuseChangedAccount(request: Request, userId: string): Response | null {
  const sentAs = request.headers.get(SIGNED_IN_AS_HEADER);
  // Our own pages always send it. A request without it was made by hand.
  if (sentAs === null) return refuse(400, CHECK_WHAT_YOU_SENT);
  if (sentAs !== userId) return refuse(409, SIGNED_IN_AS_SOMEONE_ELSE);
  return null;
}

/**
 * Runs a route's work on the database and gives its answer. `work` builds the answer for everything it expects,
 * such as a 404 or a 409. This adds the two answers no route should write for itself:
 *
 * - On a copy of the site with no database, a 503 with `noDatabase`, and the work never starts.
 * - When the database fails, a 503. The reason goes to the server's log and never to the person.
 */
export async function answerWith(noDatabase: string, work: () => Promise<Response>): Promise<Response> {
  if (!databaseConfigured()) return refuse(503, noDatabase);
  try {
    return await work();
  } catch (error) {
    logDatabaseFailure(error);
    return refuse(503, DATABASE_FAILED);
  }
}
