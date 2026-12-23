import { answerWith } from "@/lib/api/answers";

// What the routes under /api/v1/me/favourites say when they refuse, in one place so they say it the same way.

/** Runs a read or a write of a person's favourites and gives its answer. See answerWith in lib/api/answers.ts. */
export function answerWithFavourites(work: () => Promise<Response>): Promise<Response> {
  return answerWith("Favourites can’t be saved on this copy yet.", work);
}

/**
 * Runs a read of another person's favourites and gives its answer. Who is asking decides what the answer holds
 * (blocks), so nothing between the server and the reader may keep it for someone else.
 */
export async function answerWithPublicFavourites(work: () => Promise<Response>): Promise<Response> {
  const answer = await answerWith("Favourites can’t be read on this copy yet.", work);
  answer.headers.set("Cache-Control", "private, no-store");
  return answer;
}
