import { answerWith } from "@/lib/api/answers";

// What the routes under /api/v1/me/favourites say when they refuse, in one place so they say it the same way.

/** Runs a read or a write of a person's favourites and gives its answer. See answerWith in lib/api/answers.ts. */
export function answerWithFavourites(work: () => Promise<Response>): Promise<Response> {
  return answerWith("Favourites can’t be saved on this copy yet.", work);
}
