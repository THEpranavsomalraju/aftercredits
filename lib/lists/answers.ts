import { answerWith, refuse } from "@/lib/api/answers";

// What the routes under /api/v1/me/lists say when they refuse, in one place so they all say it the same way.

/** No such list, or it is someone else's. The two always get this same answer, so nobody can learn that a list exists. */
export function listNotFound(): Response {
  return refuse(404, "That list wasn’t found.");
}

/** The person has as many lists as one account may. */
export function listsFull(): Response {
  return refuse(409, "You have as many lists as an account holds. Delete one first.");
}

/**
 * The id of a new list cannot be used. It says no more than that, because the id may be someone else's list.
 * Sending the same list again would be refused again, so the line asks for a fresh start, which makes a new id.
 */
export function listIdTaken(): Response {
  return refuse(409, "That list wasn’t saved. Reload the page and make it again.");
}

/** Runs a read or a write of a person's lists and gives its answer. See answerWith in lib/api/answers.ts. */
export function answerWithLists(work: () => Promise<Response>): Promise<Response> {
  return answerWith("Lists can’t be saved on this copy yet.", work);
}

/**
 * Runs a read of a list for someone who may not be its owner and gives its answer. See answerWith in lib/api/answers.ts.
 *
 * Who is asking decides what the answer holds (blocks, and their own private lists), so nothing between the
 * server and the reader may keep it for someone else, or keep it after a list is made private.
 */
export async function answerWithPublicLists(work: () => Promise<Response>): Promise<Response> {
  const answer = await answerWith("Lists can’t be read on this copy yet.", work);
  answer.headers.set("Cache-Control", "private, no-store");
  return answer;
}
