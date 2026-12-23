import { databaseConfigured, logDatabaseFailure } from "@/lib/db";
import type { ProfileAnswer, ProfileDetails } from "./details";
import { USERNAME_REASONS } from "./username";

/**
 * Reads or writes a profile in the database and makes the route's answer, for every route under /api/v1/me/profile.
 * When the database fails, the reason goes to the server's log and never to the person.
 */
export async function answerWith(work: () => Promise<ProfileDetails | null | "taken">): Promise<Response> {
  if (!databaseConfigured()) return refuse(503, "Profiles cannot be saved on this copy of the site yet.");
  try {
    const profile = await work();
    if (profile === "taken") return refuse(409, USERNAME_REASONS.taken);
    return Response.json({ keptIn: "account", profile } satisfies ProfileAnswer);
  } catch (error) {
    logDatabaseFailure(error);
    return refuse(503, "We could not reach your profile just now. Nothing was changed. Try again in a moment.");
  }
}

function refuse(status: number, error: string): Response {
  return Response.json({ error }, { status });
}
