import { answerWith, refuse } from "@/lib/api/answers";

// What the follow routes say when they refuse, in one place so they all say it the same way.

/** The line for a person who cannot be found. The browser shows it too, so it is said once, here. */
export const PERSON_NOT_FOUND = "That person wasn’t found.";

/**
 * Nobody has that username, or they have not chosen one, or a block stands between the two, or the text could
 * never be a username. All of them get this same answer, so nobody can learn from it that they were blocked.
 */
export function personNotFound(): Response {
  return refuse(404, PERSON_NOT_FOUND);
}

/** The person's own username. */
export function cannotFollowYourself(): Response {
  return refuse(400, "You can’t follow yourself.");
}

/** The person follows as many people as one account may. */
export function followingFull(): Response {
  return refuse(409, "You follow as many people as an account can. Unfollow someone first.");
}

/** The person's own username. */
export function cannotBlockYourself(): Response {
  return refuse(400, "You can’t block yourself.");
}

/** The person has blocked as many people as one account may. */
export function blocksFull(): Response {
  return refuse(409, "You’ve blocked as many people as an account can. Unblock someone first.");
}

/**
 * Runs a read or a write of who a person has blocked and gives its answer. See answerWith in lib/api/answers.ts.
 * Nothing between the server and the person may keep the answer.
 */
export async function answerWithBlocks(work: () => Promise<Response>): Promise<Response> {
  const answer = await answerWith("Blocks can’t be saved on this copy yet.", work);
  answer.headers.set("Cache-Control", "private, no-store");
  return answer;
}

/** Runs a read or a write of who a person follows and gives its answer. See answerWith in lib/api/answers.ts. */
export function answerWithFollows(work: () => Promise<Response>): Promise<Response> {
  return answerWith("Follows can’t be saved on this copy yet.", work);
}

/**
 * Runs a read of what another person shows and gives its answer. See answerWith in lib/api/answers.ts.
 *
 * Who is asking decides what the answer holds (a block, in either direction), so nothing between the server and
 * the reader may keep it for someone else, or keep it after a log is made private.
 */
export async function answerWithPerson(work: () => Promise<Response>): Promise<Response> {
  const answer = await answerWith("Profiles can’t be read on this copy yet.", work);
  answer.headers.set("Cache-Control", "private, no-store");
  return answer;
}
