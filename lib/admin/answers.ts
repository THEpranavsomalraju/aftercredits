import { answerWith, refuse } from "@/lib/api/answers";

// What the routes under /api/v1/admin say to an admin. Anyone else never gets this far (lib/admin/session.ts).

export function reportNotFound(): Response {
  return refuse(404, "That report wasn’t found.");
}

/** No log with that id has words. */
export function reviewNotFound(): Response {
  return refuse(404, "That review wasn’t found.");
}

/**
 * Runs an admin's read or write and gives its answer. See answerWith in lib/api/answers.ts. The answers hold
 * what only an admin may read, so nothing between the server and the admin may keep one.
 */
export async function answerWithAdmin(work: () => Promise<Response>): Promise<Response> {
  const answer = await answerWith("Admin work needs the database, and this copy has none.", work);
  answer.headers.set("Cache-Control", "private, no-store");
  return answer;
}
