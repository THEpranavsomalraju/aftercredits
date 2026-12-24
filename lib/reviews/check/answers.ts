import { answerWith, refuse } from "@/lib/api/answers";

// What the routes for a person's own review check say, in one place so all three say it the same way.

/** "This is a review" on a text that does not sit in Thoughts: there is nothing for a person to decide. */
export function notInThoughts(): Response {
  return refuse(409, "This isn’t in Thoughts. Reload the page.");
}

/** No open appeal about that review's words as they are now. */
export function appealNotFound(): Response {
  return refuse(404, "That appeal wasn’t found.");
}

/**
 * Runs a read or write of a person's own review check and gives its answer. See answerWith in lib/api/answers.ts.
 * The answer holds what only the writer may read, so nothing between the server and them may keep it.
 */
export async function answerWithMyCheck(work: () => Promise<Response>): Promise<Response> {
  const answer = await answerWith("Reviews aren’t checked on this copy.", work);
  answer.headers.set("Cache-Control", "private, no-store");
  return answer;
}
