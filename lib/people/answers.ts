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

/** Runs a read or a write of who a person follows and gives its answer. See answerWith in lib/api/answers.ts. */
export function answerWithFollows(work: () => Promise<Response>): Promise<Response> {
  return answerWith("Follows can’t be saved on this copy yet.", work);
}
