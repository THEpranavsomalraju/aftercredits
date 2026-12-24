import { answerWith } from "@/lib/api/answers";

// What the routes under /api/v1/me/double-bills say when they refuse, in one place so they say it the same way.

/** Runs a read or a write of a person's double bills and gives its answer. See answerWith in lib/api/answers.ts. */
export function answerWithBills(work: () => Promise<Response>): Promise<Response> {
  return answerWith("Double bills can’t be saved on this copy yet.", work);
}
