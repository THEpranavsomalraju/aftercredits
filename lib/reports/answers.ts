import { answerWith, refuse } from "@/lib/api/answers";
import { REPORTS_OPEN_MAX } from "@/lib/config";
import { formatCount } from "@/lib/format";

// What POST /api/v1/reports says when it refuses.

/** The report is on the person's own review, or on themself. */
export function ownReport(): Response {
  return refuse(400, "You can’t report yourself or your own review.");
}

/** The person has as many open reports as one account may. */
export function reportsFull(): Response {
  return refuse(409, `You have ${formatCount(REPORTS_OPEN_MAX)} open reports, the most one account can have. This one wasn’t saved.`);
}

/**
 * Runs a write of a report and gives its answer. See answerWith in lib/api/answers.ts. Nothing between the
 * server and the person may keep the answer.
 */
export async function answerWithReports(work: () => Promise<Response>): Promise<Response> {
  const answer = await answerWith("Reports can’t be saved on this copy yet.", work);
  answer.headers.set("Cache-Control", "private, no-store");
  return answer;
}
