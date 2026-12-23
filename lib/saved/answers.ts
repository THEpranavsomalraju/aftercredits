import { answerWith, refuse } from "@/lib/api/answers";

// What the routes under /api/v1/me/saved say when they refuse, in one place so they all say it the same way.

/** The film was not under the person's "Want to watch". Another person's list is never looked at, so there is no other case. */
export function notInWantToWatch(): Response {
  return refuse(404, "That film isn’t in Want to watch.");
}

/** The person's "Want to watch" holds as many films as it may. */
export function wantToWatchFull(): Response {
  return refuse(409, "Want to watch is full. Remove a film first.");
}

/** Runs a read or a write of a person's "Want to watch" and gives its answer. See answerWith in lib/api/answers.ts. */
export function answerWithSaved(work: () => Promise<Response>): Promise<Response> {
  return answerWith("Want to watch can’t be saved on this copy yet.", work);
}
