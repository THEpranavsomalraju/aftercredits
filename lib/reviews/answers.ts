import { answerWith, refuse } from "@/lib/api/answers";

// What the two routes that read other people's reviews say, in one place so both say it the same way.

/**
 * No such review, or one this reader may not read. The two always get this same answer, so nobody can learn
 * that a private review exists.
 */
export function reviewNotFound(): Response {
  return refuse(404, "That review wasn’t found.");
}

/**
 * Runs a read of other people's reviews and gives its answer. See answerWith in lib/api/answers.ts.
 *
 * Who is asking decides what the answer holds (blocks, and their own private reviews), so nothing between the
 * server and the reader may keep it for someone else, or keep it after a review is made private.
 */
export async function answerWithReviews(work: () => Promise<Response>): Promise<Response> {
  const answer = await answerWith("Reviews can’t be read on this copy yet.", work);
  answer.headers.set("Cache-Control", "private, no-store");
  return answer;
}
