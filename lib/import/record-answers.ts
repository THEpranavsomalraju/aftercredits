import { answerWith, refuse } from "@/lib/api/answers";

// What the routes under /api/v1/me/imports say when they refuse, in one place so they all say it the same way.

/** The person has no import with that id. Another person's import is never looked at, so there is no other case. */
export function importNotFound(): Response {
  return refuse(404, "That import isn’t in your account.");
}

/** The record is over IMPORT_RECORD_MAX_BYTES. The import itself is not stopped by this: its browser still has the record. */
export function recordTooLarge(): Response {
  return refuse(400, "That’s more than your account keeps for one import.");
}

/** Runs a read or a write of an import's record and gives its answer. See answerWith in lib/api/answers.ts. */
export function answerWithImports(work: () => Promise<Response>): Promise<Response> {
  return answerWith("Imports can’t be saved on this copy yet.", work);
}
