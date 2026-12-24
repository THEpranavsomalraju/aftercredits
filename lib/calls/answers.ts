import { answerWith } from "@/lib/api/answers";

// What the routes under /api/v1/me/record say when they refuse, in one place so they say it the same way.

/** Runs a read or a write of a person's record and gives its answer. See answerWith in lib/api/answers.ts. */
export function answerWithRecord(work: () => Promise<Response>): Promise<Response> {
  return answerWith("Calls can’t be saved on this copy yet.", work);
}
