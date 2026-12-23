import { answerWith, CHECK_WHAT_YOU_SENT, refuse } from "@/lib/api/answers";
import { LOGS_MAX, LOGS_TOTAL_CHARS_MAX } from "@/lib/config";
import { formatCount } from "@/lib/format";
import { SIGNED_IN_AS_HEADER } from "./wire";

// What the routes under /api/v1/me/logs say when they refuse, in one place so the five of them say it the same way.

/** No such log, or it is someone else's. The two always get this same answer, so nobody can learn that a log exists. */
export function logNotFound(): Response {
  return refuse(404, "That log wasn’t found.");
}

/** TMDB has no such film. */
export function filmNotFound(): Response {
  return refuse(404, "That film wasn’t found. Pick it again.");
}

/** We do not have the film yet, and TMDB did not give it in time. Nothing was saved, and the same log can be sent again. */
export function filmUnavailable(): Response {
  return refuse(503, "That film didn’t load. Try again.");
}

/** The person's log holds as many logs as it may. The same line the log window shows where the browser keeps the log. */
export function logFull(): Response {
  return refuse(409, `Your log is full at ${formatCount(LOGS_MAX)}. This one wasn’t saved.`);
}

/** The person's reviews hold as many characters as one account may. */
export function tooMuchText(): Response {
  return refuse(409, `Your reviews are at the most one account can hold, ${formatCount(LOGS_TOTAL_CHARS_MAX)} characters. This one wasn’t saved.`);
}

/** A log made in the log window always has the day it was watched. */
export const DATE_NEEDED = "Pick a date.";

/**
 * The id of a new log cannot be used. It says no more than that, because the id may be someone else's log.
 * Sending the same log again would be refused again, so the line asks for a fresh start, which makes a new id.
 */
export function idTaken(): Response {
  return refuse(409, "That log wasn’t saved. Reload the page and log it again.");
}

/**
 * The guard against a changed account, for every route that writes. Null when the write may go on.
 * See SIGNED_IN_AS_HEADER. `userId` is the id requireUser() gave, and it alone decides whose log is written.
 */
export function refuseChangedAccount(request: Request, userId: string): Response | null {
  const sentAs = request.headers.get(SIGNED_IN_AS_HEADER);
  // Our own pages always send it. A request without it was made by hand.
  if (sentAs === null) return refuse(400, CHECK_WHAT_YOU_SENT);
  if (sentAs !== userId) return refuse(409, "You’re signed in as someone else in this browser now. Reload the page.");
  return null;
}

/** Runs a write to a person's logs and gives its answer. See answerWith in lib/api/answers.ts. */
export function answerWithLogs(work: () => Promise<Response>): Promise<Response> {
  return answerWith("Logs can’t be saved on this copy yet.", work);
}
